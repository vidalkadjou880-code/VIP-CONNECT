/**
 * supabase-client.js - Seul point d'accès aux données.
 *
 * La clé ci-dessous est la clé publique « anon » : elle est faite pour être visible.
 * La protection vient des règles d'accès de la base (supabase/migrations).
 * Les fonctions de lecture lèvent une erreur en cas d'échec : une panne réseau
 * ne doit jamais ressembler à « aucune réservation ».
 */
const SUPABASE_CONFIG = {
    url: 'https://ngecktssfnpzcpsjvhhc.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5nZWNrdHNzZm5wemNwc2p2aGhjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIwNDEyNDEsImV4cCI6MjA5NzYxNzI0MX0.3zAkWkVZXbuxyHRTc0Vk8sXNB9DtS_XdOSH37XftM5k'
};

const vipSupabase = {
    client: (window.supabase && typeof window.supabase.createClient === 'function')
        ? window.supabase.createClient(SUPABASE_CONFIG.url, SUPABASE_CONFIG.anonKey)
        : null,

    // ------------------------------------------------------------- Outils
    _unwrap: function ({ data, error }) {
        if (error) throw new Error(error.message);
        return data;
    },

    _rpc: async function (name, params = {}) {
        if (!this.client) throw new Error('Connexion au serveur indisponible');
        return this._unwrap(await this.client.rpc(name, params));
    },

    // Lit toutes les lignes, même au-delà de la limite de 1000 par requête
    _all: async function (table, key) {
        if (!this.client) throw new Error('Connexion au serveur indisponible');
        const rows = [];
        for (let from = 0; ; from += 1000) {
            const page = this._unwrap(await this.client.from(table).select('*').order(key).range(from, from + 999));
            rows.push(...page);
            if (page.length < 1000) return rows;
        }
    },

    // ------------------------------------------------------------- Connexion
    getSession: async function () {
        if (!this.client) return null;
        const { data } = await this.client.auth.getSession();
        return data ? data.session : null;
    },

    signIn: async function (email, password) {
        const { error } = await this.client.auth.signInWithPassword({ email, password });
        return { success: !error, error: error ? error.message : null };
    },

    setSession: async function (tokens) {
        const { error } = await this.client.auth.setSession(tokens);
        return { success: !error, error: error ? error.message : null };
    },

    signOut: async function () {
        if (this.client) await this.client.auth.signOut({ scope: 'local' });
    },

    sendCode: async function (email, metadata = {}) {
        const { error } = await this.client.auth.signInWithOtp({
            email,
            options: { shouldCreateUser: true, emailRedirectTo: window.location.origin + '/', data: metadata }
        });
        return { success: !error, error: error ? error.message : null };
    },

    verifyCode: async function (email, token) {
        let error = null;
        for (const type of ['email', 'signup', 'magiclink']) {
            ({ error } = await this.client.auth.verifyOtp({ email, token, type }));
            if (!error) return { success: true };
        }
        return { success: false, error: error.message };
    },

    verifyTokenHash: async function (token_hash, type) {
        const { error } = await this.client.auth.verifyOtp({ token_hash, type });
        return { success: !error, error: error ? error.message : null };
    },

    setPassword: async function (password) {
        const { error } = await this.client.auth.updateUser({ password });
        // Remettre le même mot de passe n'est pas un échec
        if (error && error.code !== 'same_password') return { success: false, error: error.message };
        return { success: true };
    },

    // Profil et rôles du compte connecté, décidés par la base
    myContext: async function (profile = {}) {
        const ctx = await this._rpc('vip_my_context', {
            p_firstname: profile.firstname || null,
            p_lastname: profile.lastname || null,
            p_phone: profile.phone || null
        });
        return {
            uid: ctx.uid,
            email: ctx.email,
            error: ctx.error || null,
            user: ctx.user ? this._toUser(ctx.user) : null,
            driver: ctx.driver ? this._toDriver(ctx.driver) : null
        };
    },

    driverActivated: function () { return this._rpc('vip_driver_activated'); },

    // ------------------------------------------------------------- Conversions
    _toUser: u => ({
        phone: u.phone, firstname: u.firstname || '', lastname: u.lastname || '', email: u.email || '',
        isAdmin: !!u.is_admin, kyc: u.kyc || { status: 'none' }, authId: u.auth_id || null
    }),

    _toDriver: d => ({
        id: d.id, firstname: d.firstname, lastname: d.lastname, email: d.email, phone: d.phone,
        vehicleName: d.vehicle_name || 'Changan VIP #1', vehiclePlate: d.vehicle_plate || '',
        passwordSet: !!d.password_set, status: d.status || 'actif', authId: d.auth_id || null
    }),

    _toReservation: r => ({
        id: r.id, date: r.date, time: r.time, route: r.route, phone: r.phone || '',
        passengerName: r.passenger_name || '', txId: r.tx_id || '', amount: Number(r.amount) || 0,
        vehicleId: Number(r.vehicle_id) || 1, seatId: r.seat_id, userId: r.user_id || null,
        tripType: r.trip_type, returnDate: r.return_date, returnTime: r.return_time, parentId: r.parent_id,
        paymentStatus: r.payment_status, paymentProvider: r.payment_provider || '', paidAt: r.paid_at,
        boarded: !!r.boarded, boardedAt: r.boarded_at || null, driverName: r.driver_name || ''
    }),

    _toTrip: t => ({
        id: t.id, date: t.date, time: t.time, route: t.route, driverId: t.driver_id, driverName: t.driver_name,
        driverPhone: t.driver_phone, vehicleId: Number(t.vehicle_id) || 1, vehicleName: t.vehicle_name || 'Changan VIP #1',
        status: t.status || 'en_cours', startedAt: t.started_at, endedAt: t.ended_at
    }),

    // ------------------------------------------------------------- Clients et identité
    fetchUsers: async function () { return (await this._all('vip_users', 'phone')).map(this._toUser); },

    uploadKycDocument: async function (uid, docType, blob) {
        const path = `${uid}/${docType}_${Date.now()}.jpg`;
        this._unwrap(await this.client.storage.from('kyc-documents').upload(path, blob, { contentType: 'image/jpeg' }));
        return path;
    },

    submitKyc: function (k) {
        return this._rpc('vip_submit_kyc', {
            p_firstname: k.firstname, p_lastname: k.lastname, p_doc_type: k.docType, p_doc_number: k.docNumber,
            p_dob: k.dob, p_recto: k.recto, p_verso: k.verso, p_selfie: k.selfie
        });
    },

    reviewKyc: function (phone, status, comments) {
        return this._rpc('vip_admin_review_kyc', { p_phone: phone, p_status: status, p_comments: comments });
    },

    // Lien temporaire (5 min) vers un document privé. Accepte aussi les anciens formats.
    kycDocumentUrl: async function (value) {
        if (!value || typeof value !== 'string') return '';
        if (/^data:image\/(png|jpe?g|webp);base64,/.test(value)) return value;
        const path = value.includes('/kyc-documents/') ? decodeURIComponent(value.split('/kyc-documents/')[1].split('?')[0]) : value;
        const { data, error } = await this.client.storage.from('kyc-documents').createSignedUrl(path, 300);
        return error ? '' : data.signedUrl;
    },

    // ------------------------------------------------------------- Réservations et règlements
    fetchReservations: async function () { return (await this._all('vip_reservations', 'id')).map(this._toReservation); },

    fetchTakenSeats: async function () {
        return (await this._rpc('vip_taken_seats')).map(s => ({
            date: s.date, time: s.time, route: s.route, vehicleId: Number(s.vehicle_id) || 1, seatId: s.seat_id
        }));
    },

    createBooking: async function (b) {
        const res = await this._rpc('vip_create_booking', {
            p_route: b.route, p_date: b.date, p_time: b.time, p_seat: b.seatId, p_phone: b.phone,
            p_return_date: b.returnDate || null, p_return_time: b.returnTime || null
        });
        return res.error ? res : { reservations: res.reservations.map(this._toReservation) };
    },

    cancelBooking: function (id) { return this._rpc('vip_cancel_booking', { p_res_id: id }); },

    markPaid: function (id, provider, reference = null) {
        return this._rpc('vip_mark_paid', { p_res_id: id, p_provider: provider, p_reference: reference });
    },

    fetchPayments: async function () {
        return (await this._all('vip_payments', 'tx_id')).map(p => ({
            txId: p.tx_id, passengerName: p.passenger_name || '', phone: p.phone || '', provider: p.provider || '',
            amount: Number(p.amount) || 0, date: p.date || '', status: p.status
        }));
    },

    staffTicket: function (id, pin = null, board = false) {
        return this._rpc('vip_staff_ticket', { p_res_id: id, p_pin: pin, p_board: board });
    },

    // ------------------------------------------------------------- Avis
    fetchReviews: async function () {
        if (!this.client) throw new Error('Connexion au serveur indisponible');
        return this._unwrap(await this.client.from('vip_reviews')
            .select('id, author, role, stars, text, date, verified').order('id', { ascending: false }).limit(100));
    },

    addReview: function (stars, text, role) {
        return this._rpc('vip_add_review', { p_stars: stars, p_text: text, p_role: role });
    },

    // ------------------------------------------------------------- Chauffeurs et voyages
    fetchDrivers: async function () { return (await this._all('vip_drivers', 'id')).map(this._toDriver); },

    addDriver: async function (d) {
        this._unwrap(await this.client.from('vip_drivers').insert({
            id: d.id, firstname: d.firstname, lastname: d.lastname, email: d.email, phone: d.phone, vehicle_name: d.vehicleName
        }));
    },

    setDriverStatus: async function (id, status) {
        this._unwrap(await this.client.from('vip_drivers').update({ status, updated_at: new Date().toISOString() }).eq('id', id));
    },

    deleteDriver: async function (id) {
        this._unwrap(await this.client.from('vip_drivers').delete().eq('id', id));
    },

    fetchTrips: async function () { return (await this._all('vip_trips', 'id')).map(this._toTrip); },

    saveTrip: async function (t) {
        this._unwrap(await this.client.from('vip_trips').upsert({
            id: t.id, date: t.date, time: t.time, route: t.route, driver_id: t.driverId, driver_name: t.driverName,
            driver_phone: t.driverPhone, vehicle_id: t.vehicleId, vehicle_name: t.vehicleName, status: t.status,
            started_at: t.startedAt, ended_at: t.endedAt
        }, { onConflict: 'id' }));
    },

    // ------------------------------------------------------------- Position des véhicules
    fetchVehicleLocations: async function () {
        if (!this.client) return [];
        return this._unwrap(await this.client.from('vip_vehicle_locations').select('*').order('vehicle_id'));
    },

    updateVehicleLocation: async function (l) {
        this._unwrap(await this.client.from('vip_vehicle_locations').upsert({
            vehicle_id: l.vehicleId, vehicle_name: l.vehicleName, route: l.route, lat: l.lat, lng: l.lng,
            speed_kmh: l.speedKmh, status: l.status, driver_name: l.driverName, driver_phone: l.driverPhone,
            updated_at: new Date().toISOString()
        }, { onConflict: 'vehicle_id' }));
    },

    // ------------------------------------------------------------- Réglages et SOS
    getSetting: async function (key) {
        const row = this._unwrap(await this.client.from('vip_settings').select('value').eq('key', key).maybeSingle());
        return row ? row.value : null;
    },

    setSetting: async function (key, value) {
        this._unwrap(await this.client.from('vip_settings')
            .upsert({ key, value: String(value), updated_at: new Date().toISOString() }, { onConflict: 'key' }));
    },

    fetchSosAlerts: async function () {
        return this._unwrap(await this.client.from('vip_sos_alerts').select('*').order('created_at', { ascending: false }).limit(50));
    },

    saveSosAlert: async function (a) {
        this._unwrap(await this.client.from('vip_sos_alerts').insert({
            id: a.id, user_name: a.userName, user_phone: a.userPhone, user_email: a.userEmail,
            lat: a.lat, lng: a.lng, message: 'Bouton SOS maintenu 3 secondes'
        }));
    },

    resolveSosAlert: async function (id) {
        this._unwrap(await this.client.from('vip_sos_alerts').update({ status: 'resolved' }).eq('id', id));
    }
};

window.vipSupabase = vipSupabase;
