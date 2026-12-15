-- =====================================================================
-- VIP Connect : sécurité, rôles et réservations côté serveur
-- À exécuter UNE FOIS, en même temps que la mise en ligne du nouveau code.
-- Faites une sauvegarde avant : les mots de passe en clair sont supprimés.
-- =====================================================================
BEGIN;

-- ---------------------------------------------------------------------
-- 1. Colonnes
-- ---------------------------------------------------------------------
ALTER TABLE public.vip_users ADD COLUMN IF NOT EXISTS auth_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.vip_users DROP COLUMN IF EXISTS password;

ALTER TABLE public.vip_drivers ADD COLUMN IF NOT EXISTS auth_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.vip_drivers DROP COLUMN IF EXISTS password;
ALTER TABLE public.vip_drivers DROP COLUMN IF EXISTS invite_token;
-- Les anciens mots de passe chauffeurs n'existent plus : chacun doit réactiver son accès
UPDATE public.vip_drivers SET password_set = FALSE;

ALTER TABLE public.vip_reservations
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS trip_type TEXT NOT NULL DEFAULT 'oneway',
    ADD COLUMN IF NOT EXISTS return_date TEXT,
    ADD COLUMN IF NOT EXISTS return_time TEXT,
    ADD COLUMN IF NOT EXISTS parent_id TEXT REFERENCES public.vip_reservations(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'a_payer',
    ADD COLUMN IF NOT EXISTS payment_provider TEXT,
    ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS seat_locked BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS reminder_2h_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS reminder_1h_at TIMESTAMPTZ;

ALTER TABLE public.vip_reservations DROP CONSTRAINT IF EXISTS vip_reservations_payment_status_check;
ALTER TABLE public.vip_reservations ADD CONSTRAINT vip_reservations_payment_status_check
    CHECK (payment_status IN ('a_payer', 'paye', 'annule'));
UPDATE public.vip_reservations SET trip_type = 'roundtrip' WHERE amount = 35000;

-- Un siège = une réservation. Les doublons déjà présents gardent leur billet
-- mais seule la plus ancienne réservation verrouille le siège.
WITH ranked AS (
    SELECT id, row_number() OVER (PARTITION BY date, time, route, vehicle_id, seat_id ORDER BY created_at, id) AS n
    FROM public.vip_reservations WHERE seat_id IS NOT NULL
)
UPDATE public.vip_reservations r SET seat_locked = TRUE FROM ranked WHERE ranked.id = r.id AND ranked.n = 1;
CREATE UNIQUE INDEX IF NOT EXISTS vip_reservations_siege_unique
    ON public.vip_reservations (date, time, route, vehicle_id, seat_id) WHERE seat_locked;
CREATE INDEX IF NOT EXISTS vip_reservations_user_idx ON public.vip_reservations (user_id);

ALTER TABLE public.vip_payments ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.vip_payments ADD COLUMN IF NOT EXISTS reservation_id TEXT;
-- Les paiements enregistrés jusqu'ici venaient du simulateur : aucun argent n'a été encaissé
UPDATE public.vip_payments SET status = 'simulation' WHERE reservation_id IS NULL;

ALTER TABLE public.vip_sos_alerts ADD COLUMN IF NOT EXISTS user_id UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.vip_reviews ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.vip_reviews ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT FALSE;
DELETE FROM public.vip_reviews WHERE id IN (1, 2, 3) AND author IN ('Marc Ndongo', 'Sandra Eboua', 'Paul Kotto');

CREATE TABLE IF NOT EXISTS public.vip_pin_attempts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    res_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Le PIN 2846 figurait dans le code public : on le remplace par un code aléatoire
-- (visible et modifiable dans la console admin, onglet sécurité)
UPDATE public.vip_settings
    SET value = lpad(floor(random() * 1000000)::int::text, 6, '0'), updated_at = now()
    WHERE key = 'qr_verification_pin' AND value = '2846';

-- ---------------------------------------------------------------------
-- 2. Administrateur : la table était modifiable par tous, on repart de zéro
-- ---------------------------------------------------------------------
UPDATE public.vip_users SET is_admin = FALSE;
UPDATE public.vip_users SET email = NULL
    WHERE lower(email) = 'vidalkadjou880@gmail.com' AND phone <> '698346898';
INSERT INTO public.vip_users (phone, firstname, lastname, email, is_admin, kyc)
VALUES ('698346898', 'Vidal', 'Kadjou', 'vidalkadjou880@gmail.com', TRUE, '{"status":"approved"}'::jsonb)
ON CONFLICT (phone) DO UPDATE SET email = EXCLUDED.email, is_admin = TRUE, kyc = EXCLUDED.kyc;

-- ---------------------------------------------------------------------
-- 3. Fonctions de rôle
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vip_norm_phone(p TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT regexp_replace(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '^237', '')
$$;

-- Identité utilisée partout : vide si la session n'a pas été ouverte avec un code reçu par email.
-- Un mot de passe volé ne suffit donc pas, même en appelant Supabase directement.
CREATE OR REPLACE FUNCTION public.vip_uid() RETURNS UUID
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT auth.uid() WHERE coalesce(auth.jwt()->'amr', '[]'::jsonb) @> '[{"method":"otp"}]'::jsonb
$$;

CREATE OR REPLACE FUNCTION public.vip_is_admin() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (SELECT 1 FROM public.vip_users WHERE auth_id = public.vip_uid() AND is_admin)
$$;

CREATE OR REPLACE FUNCTION public.vip_driver_id() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT id FROM public.vip_drivers WHERE auth_id = public.vip_uid() AND status <> 'suspendu'
$$;

CREATE OR REPLACE FUNCTION public.vip_today() RETURNS TEXT
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT to_char(now() AT TIME ZONE 'Africa/Douala', 'YYYY-MM-DD')
$$;

CREATE OR REPLACE FUNCTION public.vip_departure(p_date TEXT, p_time TEXT) RETURNS TIMESTAMPTZ
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT (p_date || ' ' || p_time)::timestamp AT TIME ZONE 'Africa/Douala'
$$;

-- ---------------------------------------------------------------------
-- 4. Compte connecté : rattache le profil à l'email VÉRIFIÉ et renvoie les rôles
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vip_my_context(
    p_firstname TEXT DEFAULT NULL, p_lastname TEXT DEFAULT NULL, p_phone TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_uid UUID := public.vip_uid();
    v_email TEXT;
    v_meta JSONB;
    v_user public.vip_users;
    v_driver public.vip_drivers;
    v_phone TEXT;
    v_first TEXT;
    v_last TEXT;
BEGIN
    SELECT lower(email), coalesce(raw_user_meta_data, '{}'::jsonb) INTO v_email, v_meta
        FROM auth.users WHERE id = v_uid AND email_confirmed_at IS NOT NULL;
    IF v_email IS NULL THEN
        RETURN jsonb_build_object('error', 'not_authenticated');
    END IF;

    SELECT * INTO v_driver FROM public.vip_drivers WHERE auth_id = v_uid;
    IF NOT FOUND THEN
        UPDATE public.vip_drivers SET auth_id = v_uid, updated_at = now()
            WHERE id = (SELECT id FROM public.vip_drivers WHERE auth_id IS NULL AND lower(email) = v_email ORDER BY created_at LIMIT 1)
            RETURNING * INTO v_driver;
    END IF;

    SELECT * INTO v_user FROM public.vip_users WHERE auth_id = v_uid;
    IF NOT FOUND THEN
        UPDATE public.vip_users SET auth_id = v_uid, updated_at = now()
            WHERE phone = (SELECT phone FROM public.vip_users WHERE auth_id IS NULL AND lower(email) = v_email
                           ORDER BY is_admin DESC, created_at LIMIT 1)
            RETURNING * INTO v_user;
        IF FOUND THEN
            -- Compte existant : on lui rend ses anciens billets
            UPDATE public.vip_reservations SET user_id = v_uid
                WHERE user_id IS NULL AND public.vip_norm_phone(phone) = public.vip_norm_phone(v_user.phone);
        END IF;
    END IF;

    IF v_user.phone IS NULL AND v_driver.id IS NULL THEN
        v_phone := public.vip_norm_phone(coalesce(nullif(p_phone, ''), v_meta->>'phone'));
        v_first := left(trim(coalesce(nullif(p_firstname, ''), v_meta->>'firstname', '')), 80);
        v_last := left(trim(coalesce(nullif(p_lastname, ''), v_meta->>'lastname', '')), 80);
        IF v_phone !~ '^[0-9]{8,15}$' OR v_first = '' OR v_last = '' THEN
            RETURN jsonb_build_object('error', 'profile_required', 'email', v_email);
        END IF;
        INSERT INTO public.vip_users (phone, firstname, lastname, email, auth_id, is_admin, kyc)
            VALUES (v_phone, v_first, v_last, v_email, v_uid, FALSE, '{"status":"none"}'::jsonb)
            ON CONFLICT (phone) DO NOTHING RETURNING * INTO v_user;
        IF v_user.phone IS NULL THEN
            RETURN jsonb_build_object('error', 'phone_taken', 'email', v_email);
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'uid', v_uid, 'email', v_email,
        'user', CASE WHEN v_user.phone IS NULL THEN NULL ELSE to_jsonb(v_user) END,
        'driver', CASE WHEN v_driver.id IS NULL THEN NULL ELSE to_jsonb(v_driver) END);
END $$;

CREATE OR REPLACE FUNCTION public.vip_driver_activated() RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.vip_drivers SET password_set = TRUE, updated_at = now() WHERE auth_id = public.vip_uid()
$$;

-- ---------------------------------------------------------------------
-- 5. Vérification d'identité
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vip_submit_kyc(
    p_firstname TEXT, p_lastname TEXT, p_doc_type TEXT, p_doc_number TEXT, p_dob TEXT,
    p_recto TEXT, p_verso TEXT, p_selfie TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_prefix TEXT := public.vip_uid()::text || '/';
    v_user public.vip_users;
BEGIN
    SELECT * INTO v_user FROM public.vip_users WHERE auth_id = public.vip_uid() FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_authenticated'); END IF;
    IF v_user.kyc->>'status' = 'approved' THEN RETURN jsonb_build_object('error', 'already_approved'); END IF;
    IF coalesce(p_doc_type, '') NOT IN ('cni', 'passport') OR coalesce(trim(p_doc_number), '') = '' OR coalesce(p_dob, '') = ''
       OR NOT coalesce(starts_with(p_recto, v_prefix), FALSE)
       OR NOT coalesce(starts_with(p_selfie, v_prefix), FALSE)
       OR (p_doc_type = 'cni' AND NOT coalesce(starts_with(p_verso, v_prefix), FALSE))
       OR (p_verso IS NOT NULL AND NOT starts_with(p_verso, v_prefix)) THEN
        RETURN jsonb_build_object('error', 'invalid_documents');
    END IF;
    UPDATE public.vip_users SET updated_at = now(), kyc = jsonb_build_object(
        'status', 'pending', 'firstname', left(p_firstname, 80), 'lastname', left(p_lastname, 80),
        'docType', p_doc_type, 'docNumber', left(trim(p_doc_number), 60), 'dob', left(p_dob, 20),
        'documents', jsonb_build_object('recto', p_recto, 'verso', p_verso, 'selfie', p_selfie),
        'submittedAt', now(), 'comments', '')
        WHERE auth_id = public.vip_uid() RETURNING * INTO v_user;
    RETURN jsonb_build_object('user', to_jsonb(v_user));
END $$;

CREATE OR REPLACE FUNCTION public.vip_admin_review_kyc(p_phone TEXT, p_status TEXT, p_comments TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NOT public.vip_is_admin() THEN RETURN jsonb_build_object('error', 'forbidden'); END IF;
    IF coalesce(p_status, '') NOT IN ('approved', 'rejected') THEN RETURN jsonb_build_object('error', 'invalid_status'); END IF;
    UPDATE public.vip_users SET updated_at = now(),
        kyc = coalesce(kyc, '{}'::jsonb) || jsonb_build_object('status', p_status, 'comments', left(coalesce(p_comments, ''), 500), 'reviewedAt', now())
        WHERE phone = p_phone;
    IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
    RETURN jsonb_build_object('ok', TRUE);
END $$;

-- ---------------------------------------------------------------------
-- 6. Réservations
-- ---------------------------------------------------------------------
-- Sièges occupés, sans aucune donnée personnelle
CREATE OR REPLACE FUNCTION public.vip_taken_seats()
RETURNS TABLE (date TEXT, "time" TEXT, route TEXT, vehicle_id INTEGER, seat_id TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT r.date, r.time, r.route, r.vehicle_id, r.seat_id FROM public.vip_reservations r
    WHERE r.seat_locked AND r.date >= public.vip_today()
$$;

CREATE OR REPLACE FUNCTION public.vip_valid_slot(p_route TEXT, p_date TEXT, p_time TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
    IF NOT coalesce((p_route = 'Douala - Yaoundé' AND p_time IN ('04:30', '15:00'))
        OR (p_route = 'Yaoundé - Douala' AND p_time IN ('10:00', '15:00')), FALSE) THEN RETURN FALSE; END IF;
    IF coalesce(p_date, '') !~ '^\d{4}-\d{2}-\d{2}$' THEN RETURN FALSE; END IF;
    RETURN public.vip_departure(p_date, p_time) > now()
       AND public.vip_departure(p_date, p_time) < now() + interval '180 days';
EXCEPTION WHEN others THEN RETURN FALSE;
END $$;

CREATE OR REPLACE FUNCTION public.vip_create_booking(
    p_route TEXT, p_date TEXT, p_time TEXT, p_seat TEXT, p_phone TEXT,
    p_return_date TEXT DEFAULT NULL, p_return_time TEXT DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_user public.vip_users;
    v_round BOOLEAN := p_return_date IS NOT NULL;
    v_id TEXT := 'RES-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    v_back TEXT := CASE WHEN p_route = 'Douala - Yaoundé' THEN 'Yaoundé - Douala' ELSE 'Douala - Yaoundé' END;
    v_seat TEXT;
    v_done BOOLEAN := FALSE;
BEGIN
    -- Le verrou évite de contourner la limite par des demandes simultanées
    SELECT * INTO v_user FROM public.vip_users WHERE auth_id = public.vip_uid() FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_authenticated'); END IF;
    IF coalesce(v_user.kyc->>'status', '') <> 'approved' THEN RETURN jsonb_build_object('error', 'kyc_required'); END IF;
    IF public.vip_norm_phone(p_phone) !~ '^6[0-9]{8}$' THEN RETURN jsonb_build_object('error', 'invalid_phone'); END IF;
    IF coalesce(p_seat, '') NOT IN ('front', 'back_left', 'back_right') THEN RETURN jsonb_build_object('error', 'invalid_seat'); END IF;
    IF NOT public.vip_valid_slot(p_route, p_date, p_time) THEN RETURN jsonb_build_object('error', 'invalid_slot'); END IF;
    IF v_round THEN
        IF NOT public.vip_valid_slot(v_back, p_return_date, p_return_time)
           OR public.vip_departure(p_return_date, p_return_time) <= public.vip_departure(p_date, p_time) + interval '4 hours' THEN
            RETURN jsonb_build_object('error', 'invalid_return');
        END IF;
    END IF;
    IF (SELECT count(*) FROM public.vip_reservations
        WHERE user_id = public.vip_uid() AND parent_id IS NULL AND payment_status = 'a_payer' AND date >= public.vip_today()) >= 3 THEN
        RETURN jsonb_build_object('error', 'too_many_unpaid');
    END IF;

    BEGIN
        INSERT INTO public.vip_reservations (id, date, time, route, phone, passenger_name, amount, vehicle_id, seat_id,
                user_id, trip_type, return_date, return_time, seat_locked)
            VALUES (v_id, p_date, p_time, p_route, public.vip_norm_phone(p_phone), v_user.firstname || ' ' || v_user.lastname,
                CASE WHEN v_round THEN 35000 ELSE 20000 END, 1, p_seat,
                public.vip_uid(), CASE WHEN v_round THEN 'roundtrip' ELSE 'oneway' END, p_return_date, p_return_time, TRUE);
    EXCEPTION WHEN unique_violation THEN
        RETURN jsonb_build_object('error', 'seat_taken');
    END;

    IF v_round THEN
        -- Même siège au retour si possible, sinon un autre siège libre
        FOREACH v_seat IN ARRAY ARRAY[p_seat, 'front', 'back_left', 'back_right'] LOOP
            BEGIN
                INSERT INTO public.vip_reservations (id, date, time, route, phone, passenger_name, amount, vehicle_id, seat_id,
                        user_id, trip_type, parent_id, seat_locked)
                    VALUES (v_id || '-R', p_return_date, p_return_time, v_back, public.vip_norm_phone(p_phone),
                        v_user.firstname || ' ' || v_user.lastname, 0, 1, v_seat, public.vip_uid(), 'return', v_id, TRUE);
                v_done := TRUE;
            EXCEPTION WHEN unique_violation THEN NULL;
            END;
            EXIT WHEN v_done;
        END LOOP;
        IF NOT v_done THEN
            DELETE FROM public.vip_reservations WHERE id = v_id;
            RETURN jsonb_build_object('error', 'return_full');
        END IF;
    END IF;

    RETURN jsonb_build_object('reservations',
        (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM public.vip_reservations r WHERE r.id = v_id OR r.parent_id = v_id));
END $$;

-- Annulation : le client tant que ce n'est pas réglé, l'administrateur à tout moment
CREATE OR REPLACE FUNCTION public.vip_cancel_booking(p_res_id TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_res public.vip_reservations;
BEGIN
    SELECT * INTO v_res FROM public.vip_reservations
        WHERE id = (SELECT coalesce(parent_id, id) FROM public.vip_reservations WHERE id = p_res_id) FOR UPDATE;
    IF NOT FOUND OR NOT (public.vip_is_admin() OR coalesce(v_res.user_id = public.vip_uid(), FALSE)) THEN
        RETURN jsonb_build_object('error', 'not_found');
    END IF;
    IF v_res.payment_status = 'annule' THEN RETURN jsonb_build_object('ok', TRUE); END IF;
    IF NOT public.vip_is_admin() AND v_res.payment_status <> 'a_payer' THEN
        RETURN jsonb_build_object('error', 'already_paid');
    END IF;
    IF coalesce(v_res.boarded, FALSE) THEN RETURN jsonb_build_object('error', 'already_boarded'); END IF;
    UPDATE public.vip_reservations SET payment_status = 'annule', seat_locked = FALSE
        WHERE id = v_res.id OR parent_id = v_res.id;
    UPDATE public.vip_payments SET status = 'a_rembourser' WHERE reservation_id = v_res.id AND status = 'success';
    RETURN jsonb_build_object('ok', TRUE);
END $$;

-- Règlement. Aujourd'hui appelé par l'administrateur ; demain par le webhook
-- de l'agrégateur de paiement (clé service_role, côté serveur uniquement).
CREATE OR REPLACE FUNCTION public.vip_mark_paid(p_res_id TEXT, p_provider TEXT, p_reference TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_res public.vip_reservations;
    v_tx TEXT := coalesce(nullif(trim(p_reference), ''), 'PAY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)));
BEGIN
    IF NOT (public.vip_is_admin() OR coalesce(auth.role(), '') = 'service_role') THEN
        RETURN jsonb_build_object('error', 'forbidden');
    END IF;
    SELECT * INTO v_res FROM public.vip_reservations
        WHERE id = (SELECT coalesce(parent_id, id) FROM public.vip_reservations WHERE id = p_res_id) FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_found'); END IF;
    IF v_res.payment_status = 'paye' THEN RETURN jsonb_build_object('ok', TRUE, 'already', TRUE); END IF;
    IF v_res.payment_status = 'annule' THEN RETURN jsonb_build_object('error', 'cancelled'); END IF;
    IF EXISTS (SELECT 1 FROM public.vip_payments WHERE tx_id = v_tx) THEN
        RETURN jsonb_build_object('error', 'duplicate_reference');
    END IF;
    INSERT INTO public.vip_payments (tx_id, passenger_name, phone, provider, amount, date, status, user_id, reservation_id)
        VALUES (v_tx, v_res.passenger_name, v_res.phone, p_provider, v_res.amount,
            to_char(now() AT TIME ZONE 'Africa/Douala', 'YYYY-MM-DD HH24:MI'), 'success', v_res.user_id, v_res.id);
    UPDATE public.vip_reservations SET payment_status = 'paye', paid_at = now(), payment_provider = p_provider, tx_id = v_tx
        WHERE (id = v_res.id OR parent_id = v_res.id) AND payment_status <> 'annule';
    RETURN jsonb_build_object('ok', TRUE, 'tx_id', v_tx);
END $$;

-- ---------------------------------------------------------------------
-- 7. Contrôle du billet à l'embarquement (admin/chauffeur connecté, ou PIN employé)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vip_staff_ticket(p_res_id TEXT, p_pin TEXT DEFAULT NULL, p_board BOOLEAN DEFAULT FALSE) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_res public.vip_reservations;
    v_driver TEXT := public.vip_driver_id();
    v_key TEXT := left(coalesce(p_res_id, ''), 60);
    v_dep TIMESTAMPTZ;
BEGIN
    IF NOT public.vip_is_admin() AND v_driver IS NULL THEN
        IF (SELECT count(*) FROM public.vip_pin_attempts WHERE res_id = v_key AND created_at > now() - interval '1 hour') >= 5
           OR (SELECT count(*) FROM public.vip_pin_attempts WHERE created_at > now() - interval '1 hour') >= 30 THEN
            RETURN jsonb_build_object('error', 'too_many_attempts');
        END IF;
        IF p_pin IS NULL OR NOT EXISTS (SELECT 1 FROM public.vip_settings WHERE key = 'qr_verification_pin' AND value = trim(p_pin)) THEN
            IF p_pin IS NOT NULL THEN
                INSERT INTO public.vip_pin_attempts (res_id) VALUES (v_key);
            END IF;
            RETURN jsonb_build_object('error', 'pin_required');
        END IF;
    END IF;

    SELECT * INTO v_res FROM public.vip_reservations WHERE id = p_res_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_found'); END IF;

    IF p_board AND NOT coalesce(v_res.boarded, FALSE) THEN
        IF v_res.payment_status = 'annule' THEN RETURN jsonb_build_object('error', 'cancelled'); END IF;
        IF v_res.payment_status <> 'paye' THEN RETURN jsonb_build_object('error', 'not_paid'); END IF;
        v_dep := public.vip_departure(v_res.date, v_res.time);
        IF now() NOT BETWEEN v_dep - interval '12 hours' AND v_dep + interval '12 hours' THEN
            RETURN jsonb_build_object('error', 'wrong_date');
        END IF;
        UPDATE public.vip_reservations SET boarded = TRUE, boarded_at = now(),
            driver_name = coalesce((SELECT firstname || ' ' || lastname FROM public.vip_drivers WHERE id = v_driver), driver_name)
            WHERE id = p_res_id RETURNING * INTO v_res;
    END IF;

    RETURN jsonb_build_object('ticket', jsonb_build_object(
        'id', v_res.id, 'date', v_res.date, 'time', v_res.time, 'route', v_res.route, 'phone', v_res.phone,
        'passenger_name', v_res.passenger_name, 'vehicle_id', v_res.vehicle_id, 'seat_id', v_res.seat_id,
        'payment_status', v_res.payment_status, 'boarded', coalesce(v_res.boarded, FALSE), 'boarded_at', v_res.boarded_at));
END $$;

-- ---------------------------------------------------------------------
-- 8. Avis
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vip_add_review(p_stars INTEGER, p_text TEXT, p_role TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user public.vip_users;
BEGIN
    SELECT * INTO v_user FROM public.vip_users WHERE auth_id = public.vip_uid() FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('error', 'not_authenticated'); END IF;
    IF coalesce(p_stars, 0) NOT BETWEEN 1 AND 5 OR length(trim(coalesce(p_text, ''))) NOT BETWEEN 3 AND 1000 THEN
        RETURN jsonb_build_object('error', 'invalid_review');
    END IF;
    IF EXISTS (SELECT 1 FROM public.vip_reviews WHERE user_id = public.vip_uid() AND created_at > now() - interval '1 day') THEN
        RETURN jsonb_build_object('error', 'one_per_day');
    END IF;
    INSERT INTO public.vip_reviews (id, author, role, stars, text, date, user_id, verified)
        VALUES (floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint, v_user.firstname || ' ' || v_user.lastname,
            left(coalesce(nullif(trim(p_role), ''), 'Passager VIP'), 60), p_stars, trim(p_text), public.vip_today(), public.vip_uid(),
            EXISTS (SELECT 1 FROM public.vip_reservations WHERE user_id = public.vip_uid() AND boarded));
    RETURN jsonb_build_object('ok', TRUE);
END $$;

-- ---------------------------------------------------------------------
-- 9. Rappels de départ (serveur uniquement) : chaque rappel n'est réservé qu'une fois
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vip_claim_reminders()
RETURNS TABLE (id TEXT, kind TEXT, email TEXT, passenger_name TEXT, route TEXT, date TEXT, "time" TEXT, seat_id TEXT, vehicle_id INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE v_now TIMESTAMPTZ := now();
BEGIN
    RETURN QUERY
    WITH due AS (
        SELECT r.id AS rid, u.email AS mail,
            CASE WHEN public.vip_departure(r.date, r.time) <= v_now + interval '1 hour' THEN '1h' ELSE '2h' END AS k
        FROM public.vip_reservations r JOIN public.vip_users u ON u.auth_id = r.user_id
        WHERE r.payment_status <> 'annule' AND NOT coalesce(r.boarded, FALSE) AND u.email IS NOT NULL
          AND r.date IN (public.vip_today(), to_char((v_now AT TIME ZONE 'Africa/Douala') + interval '2 hours', 'YYYY-MM-DD'))
          AND public.vip_departure(r.date, r.time) > v_now
          AND public.vip_departure(r.date, r.time) <= v_now + interval '2 hours'
    )
    UPDATE public.vip_reservations r
        SET reminder_2h_at = CASE WHEN due.k = '2h' THEN v_now ELSE r.reminder_2h_at END,
            reminder_1h_at = CASE WHEN due.k = '1h' THEN v_now ELSE r.reminder_1h_at END
        FROM due
        WHERE r.id = due.rid AND ((due.k = '2h' AND r.reminder_2h_at IS NULL) OR (due.k = '1h' AND r.reminder_1h_at IS NULL))
        RETURNING r.id, due.k, due.mail, r.passenger_name, r.route, r.date, r.time, r.seat_id, r.vehicle_id;
END $$;

-- Si l'email échoue, on rend le rappel pour qu'il soit retenté
CREATE OR REPLACE FUNCTION public.vip_release_reminder(p_res_id TEXT, p_kind TEXT) RETURNS VOID
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.vip_reservations SET
        reminder_2h_at = CASE WHEN p_kind = '2h' THEN NULL ELSE reminder_2h_at END,
        reminder_1h_at = CASE WHEN p_kind = '1h' THEN NULL ELSE reminder_1h_at END
    WHERE id = p_res_id
$$;

-- ---------------------------------------------------------------------
-- 10. Règles d'accès : on retire TOUT l'accès public, puis on ouvre au cas par cas
-- ---------------------------------------------------------------------
DO $$
DECLARE p RECORD;
BEGIN
    FOR p IN SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' AND tablename LIKE 'vip\_%' LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
    END LOOP;
    FOR p IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'vip\_%' LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', p.tablename);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', p.tablename);
    END LOOP;
    FOR p IN SELECT oid::regprocedure AS sig FROM pg_proc
             WHERE pronamespace = 'public'::regnamespace AND proname LIKE 'vip\_%' LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', p.sig);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', p.sig);
    END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION
    public.vip_today(), public.vip_is_admin(), public.vip_driver_id(),
    public.vip_my_context(TEXT, TEXT, TEXT), public.vip_driver_activated(),
    public.vip_submit_kyc(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT), public.vip_admin_review_kyc(TEXT, TEXT, TEXT),
    public.vip_taken_seats(), public.vip_create_booking(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT),
    public.vip_cancel_booking(TEXT), public.vip_mark_paid(TEXT, TEXT, TEXT), public.vip_add_review(INTEGER, TEXT, TEXT)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.vip_staff_ticket(TEXT, TEXT, BOOLEAN), public.vip_uid() TO anon, authenticated;

GRANT SELECT ON public.vip_users, public.vip_reservations, public.vip_payments TO authenticated;
CREATE POLICY lecture ON public.vip_users FOR SELECT TO authenticated
    USING (auth_id = (SELECT public.vip_uid()) OR (SELECT public.vip_is_admin()));
CREATE POLICY lecture ON public.vip_reservations FOR SELECT TO authenticated
    USING (user_id = (SELECT public.vip_uid()) OR (SELECT public.vip_is_admin())
        OR ((SELECT public.vip_driver_id()) IS NOT NULL AND payment_status <> 'annule'
            AND date >= (SELECT public.vip_today())));
CREATE POLICY lecture ON public.vip_payments FOR SELECT TO authenticated
    USING (user_id = (SELECT public.vip_uid()) OR (SELECT public.vip_is_admin()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.vip_drivers TO authenticated;
CREATE POLICY lecture ON public.vip_drivers FOR SELECT TO authenticated USING (auth_id = (SELECT public.vip_uid()));
CREATE POLICY admin ON public.vip_drivers FOR ALL TO authenticated
    USING ((SELECT public.vip_is_admin())) WITH CHECK ((SELECT public.vip_is_admin()));

GRANT SELECT, INSERT, UPDATE ON public.vip_trips TO authenticated;
CREATE POLICY acces ON public.vip_trips FOR ALL TO authenticated
    USING (driver_id = (SELECT public.vip_driver_id()) OR (SELECT public.vip_is_admin()))
    WITH CHECK (driver_id = (SELECT public.vip_driver_id()) OR (SELECT public.vip_is_admin()));

GRANT SELECT, INSERT, UPDATE ON public.vip_vehicle_locations TO authenticated;
CREATE POLICY lecture ON public.vip_vehicle_locations FOR SELECT TO authenticated USING (TRUE);
CREATE POLICY ajout ON public.vip_vehicle_locations FOR INSERT TO authenticated
    WITH CHECK ((SELECT public.vip_driver_id()) IS NOT NULL OR (SELECT public.vip_is_admin()));
CREATE POLICY modification ON public.vip_vehicle_locations FOR UPDATE TO authenticated
    USING ((SELECT public.vip_driver_id()) IS NOT NULL OR (SELECT public.vip_is_admin()))
    WITH CHECK ((SELECT public.vip_driver_id()) IS NOT NULL OR (SELECT public.vip_is_admin()));

GRANT SELECT, INSERT, UPDATE ON public.vip_sos_alerts TO authenticated;
CREATE POLICY lecture ON public.vip_sos_alerts FOR SELECT TO authenticated
    USING (user_id = (SELECT public.vip_uid()) OR (SELECT public.vip_is_admin()));
CREATE POLICY ajout ON public.vip_sos_alerts FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT public.vip_uid()));
CREATE POLICY traitement ON public.vip_sos_alerts FOR UPDATE TO authenticated
    USING ((SELECT public.vip_is_admin())) WITH CHECK ((SELECT public.vip_is_admin()));

GRANT SELECT, INSERT, UPDATE ON public.vip_settings TO authenticated;
CREATE POLICY admin ON public.vip_settings FOR ALL TO authenticated
    USING ((SELECT public.vip_is_admin())) WITH CHECK ((SELECT public.vip_is_admin()));

GRANT SELECT (id, author, role, stars, text, date, verified) ON public.vip_reviews TO anon, authenticated;
GRANT DELETE ON public.vip_reviews TO authenticated;
CREATE POLICY lecture ON public.vip_reviews FOR SELECT TO anon, authenticated USING (TRUE);
CREATE POLICY moderation ON public.vip_reviews FOR DELETE TO authenticated USING ((SELECT public.vip_is_admin()));

-- ---------------------------------------------------------------------
-- 11. Documents d'identité : stockage privé
-- Les règles RESTRICTIVE s'imposent même si une règle plus ancienne est restée ouverte.
-- ---------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('kyc-documents', 'kyc-documents', FALSE, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

DO $$
DECLARE p RECORD;
BEGIN
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'vip\_kyc\_%' LOOP
        EXECUTE format('DROP POLICY %I ON storage.objects', p.policyname);
    END LOOP;
END $$;

CREATE POLICY vip_kyc_lecture ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'kyc-documents' AND ((storage.foldername(name))[1] = public.vip_uid()::text OR public.vip_is_admin()));
CREATE POLICY vip_kyc_ajout ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'kyc-documents' AND (storage.foldername(name))[1] = public.vip_uid()::text);

CREATE POLICY vip_kyc_verrou_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
    USING (bucket_id <> 'kyc-documents') WITH CHECK (bucket_id <> 'kyc-documents');
CREATE POLICY vip_kyc_verrou_lecture ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
    USING (bucket_id <> 'kyc-documents' OR (storage.foldername(name))[1] = public.vip_uid()::text OR public.vip_is_admin());
CREATE POLICY vip_kyc_verrou_ajout ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
    WITH CHECK (bucket_id <> 'kyc-documents' OR (storage.foldername(name))[1] = public.vip_uid()::text);
CREATE POLICY vip_kyc_verrou_modif ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
    USING (bucket_id <> 'kyc-documents' OR public.vip_is_admin())
    WITH CHECK (bucket_id <> 'kyc-documents' OR public.vip_is_admin());
CREATE POLICY vip_kyc_verrou_suppr ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
    USING (bucket_id <> 'kyc-documents' OR public.vip_is_admin());

COMMIT;
