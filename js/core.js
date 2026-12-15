/** État de l'application, session et chargement des données */
const app = {
    state: {
        users: [],          // admin : tous les clients
        reservations: [],   // admin : toutes, chauffeur : à venir, client : les siennes
        takenSeats: [],     // sièges occupés, sans donnée personnelle
        payments: [],
        reviews: [],
        drivers: [],
        trips: [],
        sosAlerts: [],
        qrPin: '',
        currentUser: null,
        currentDriver: null,
        activeAdminTab: 'reservations',
        currentReviewUserPhone: null,
        selectedPaymentDetails: null,
        lang: 'fr',
        translations: { fr: null, en: null },
        activeSection: 'home-login',
        selectedTime: null,
        selectedVehicleId: null,
        selectedSeatId: null
    },

    init: async function() {
        this.initLanguage();
        await this.loadTranslations();
        this.purgeLegacyStorage();
        this.setupDragAndDrop();
        this.setDefaultDateInput();
        this.translatePage();
        this.initStarRatingSelector();
        this.initOtpInputs();
        this.initDialogKeyListeners();
        this.initServiceWorkerAndNotifications();
        this.watchInactivity();

        // Lien d'activation chauffeur : page du mot de passe, sans passer par l'accueil ni une autre session
        if (!this.checkDriverInviteUrl()) await this.restoreSession();
        document.documentElement.classList.remove('vip-preloading');
        this.listenForSupabaseAuth();
        this.startDepartureReminderEngine();

        setInterval(() => {
            if (this.state.activeSection === 'dashboard') this.updateDynamicSchedules();
        }, 30000);

        // Actualiser quand l'utilisateur revient sur l'application
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible' || !this.state.currentUser) return;
            if (this.isSessionExpired()) this.expireSession();
            else this.syncWithSupabase();
        });
    },

    // Les versions précédentes gardaient toute la base (mots de passe compris) dans le navigateur
    purgeLegacyStorage: function() {
        ['vip_users', 'vip_reservations', 'vip_payments', 'vip_reviews', 'vip_drivers', 'vip_trips', 'vip_sos_alerts',
            'vip_qr_pin', 'vip_current_session', 'vip_current_driver', 'vip_pending_2fa', 'vip_live_vehicle_1'
        ].forEach(k => { localStorage.removeItem(k); sessionStorage.removeItem(k); });
    },

    // ------------------------------------------------------------- Outils
    // À utiliser sur toute valeur insérée dans du HTML
    esc: function(value) {
        return String(value === null || value === undefined ? '' : value)
            .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    },

    // Valeur passée en argument dans un attribut onclick="..."
    jsArg: function(value) {
        return this.esc(JSON.stringify(String(value === null || value === undefined ? '' : value)));
    },

    normalizePhone: function(phone) {
        return String(phone || '').replace(/[^0-9]/g, '').replace(/^237/, '');
    },

    normalizeEmail: function(email) {
        return String(email || '').trim().toLowerCase();
    },

    // Date du jour au Cameroun, quel que soit le fuseau de l'appareil
    today: function() {
        return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Douala', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    },

    departureDate: function(date, time) {
        return new Date(`${date}T${time}:00+01:00`);
    },

    // Le rôle vient uniquement de la base de données
    isAdminUser: function(user) {
        return !!(user && user.isAdmin);
    },

    activeReservations: function() {
        return this.state.reservations.filter(r => r.paymentStatus !== 'annule');
    },

    reservationsOf: function(user) {
        const phone = this.normalizePhone(user.phone);
        return this.state.reservations.filter(r => r.userId ? r.userId === user.authId : (phone && this.normalizePhone(r.phone) === phone));
    },

    errorText: function(code) {
        const messages = {
            not_authenticated: "Votre session a expiré. Reconnectez-vous.",
            forbidden: "Cette action est réservée à l'administration.",
            phone_taken: "Ce numéro de téléphone est déjà associé à un autre compte. Contactez l'assistance au +237 656 70 13 77 si c'est le vôtre.",
            kyc_required: "Votre identité doit être validée avant de réserver.",
            already_approved: "Votre identité est déjà validée.",
            invalid_documents: "Le dossier est incomplet. Reprenez les photos demandées.",
            invalid_phone: "Saisissez un numéro camerounais à 9 chiffres commençant par 6.",
            invalid_seat: "Choisissez un siège disponible.",
            invalid_slot: "Ce départ n'est plus disponible. Choisissez un autre horaire.",
            invalid_return: "Le retour doit partir au moins 4 heures après l'aller, sur un horaire encore disponible.",
            seat_taken: "Ce siège vient d'être réservé par un autre voyageur. Choisissez-en un autre.",
            return_full: "La navette du retour est complète. Choisissez une autre date ou un autre horaire de retour.",
            too_many_unpaid: "Vous avez déjà 3 réservations à régler. Réglez-les ou annulez-en une avant d'en ajouter.",
            already_paid: "Cette réservation est déjà réglée. Contactez l'assistance pour l'annuler.",
            already_boarded: "Ce voyage a déjà été effectué.",
            duplicate_reference: "Cette référence de paiement est déjà utilisée.",
            cancelled: "Cette réservation est annulée.",
            not_found: "Élément introuvable.",
            invalid_review: "Écrivez un avis de 3 à 1000 caractères et choisissez une note.",
            one_per_day: "Vous avez déjà publié un avis aujourd'hui."
        };
        return messages[code] || "Le serveur n'a pas pu traiter la demande. Vérifiez votre connexion et réessayez.";
    },

    // Appel d'une fonction serveur, authentifié par la session en cours
    api: async function(path, body) {
        try {
            const session = await window.vipSupabase.getSession();
            const headers = { 'Content-Type': 'application/json' };
            if (session) headers.Authorization = `Bearer ${session.access_token}`;
            const response = await fetch('/api/' + path, { method: 'POST', headers, body: JSON.stringify(body) });
            const data = await response.json();
            return { success: false, ...data };
        } catch (err) {
            return { success: false, error: "Serveur injoignable" };
        }
    },

    // ------------------------------------------------------------- Session et données
    applyContext: function(ctx) {
        const previous = this.state.currentUser;
        const isAdmin = !!(ctx.user && ctx.user.isAdmin);
        if (ctx.driver && !isAdmin) {
            this.state.currentDriver = ctx.driver;
            this.state.currentUser = {
                firstname: ctx.driver.firstname, lastname: ctx.driver.lastname, email: ctx.email, phone: ctx.driver.phone,
                authId: ctx.uid, isDriver: true, isAdmin: false, kyc: ctx.user ? ctx.user.kyc : { status: 'none' }
            };
        } else {
            this.state.currentDriver = null;
            this.state.currentUser = { ...ctx.user, email: ctx.user.email || ctx.email, authId: ctx.uid };
        }
        // Ne pas perdre les photos d'identité en cours de saisie
        if (previous && previous.authId === ctx.uid && previous.tempDocs) this.state.currentUser.tempDocs = previous.tempDocs;
    },

    clearSession: function() {
        this.stopDriverTripTrackingIfActive();
        this.stopAdminAutoSync();
        Object.assign(this.state, {
            currentUser: null, currentDriver: null, users: [], reservations: [], takenSeats: [], payments: [],
            drivers: [], trips: [], sosAlerts: [], qrPin: '', currentReviewUserPhone: null, selectedPaymentDetails: null
        });
    },

    // Déconnexion après 24 h sans activité
    SESSION_TIMEOUT_MS: 24 * 60 * 60 * 1000,
    _lastTouch: 0,

    touchActivity: function() {
        if (!this.state.currentUser || Date.now() - this._lastTouch < 60000) return;
        this._lastTouch = Date.now();
        localStorage.setItem('vip_last_activity', String(this._lastTouch));
    },

    isSessionExpired: function() {
        const last = Number(localStorage.getItem('vip_last_activity'));
        // Un chauffeur qui partage sa position est actif
        return !!last && this._driverWatchId === null && Date.now() - last >= this.SESSION_TIMEOUT_MS;
    },

    watchInactivity: function() {
        ['pointerdown', 'keydown'].forEach(type => document.addEventListener(type, () => {
            if (this.state.currentUser && this.isSessionExpired()) this.expireSession();
            else this.touchActivity();
        }, { passive: true }));
    },

    expireSession: async function() {
        await this.endSession();
        this.showSection('login');
        this.showModalAlert("Par mesure de sécurité, votre session a expiré après 24 heures d'inactivité.\n\nReconnectez-vous : un code vous sera envoyé par email.", "Session Expirée", "warning");
    },

    forgetPage: function() {
        ['vip_last_activity', 'vip_last_section', 'vip_last_admin_tab'].forEach(k => localStorage.removeItem(k));
        this._lastTouch = 0;
    },

    restoreSession: async function() {
        const section = localStorage.getItem('vip_last_section');
        const tab = localStorage.getItem('vip_last_admin_tab');
        try {
            if (window.vipSupabase && await window.vipSupabase.getSession()) {
                if (this.isSessionExpired()) return await this.expireSession();
                if (await this.openSession()) {
                    // Revenir sur la page affichée avant l'actualisation ; showSection vérifie le rôle
                    if (['dashboard', 'kyc-verification', 'reviews'].includes(section)) this.showSection(section);
                    if (this.state.activeSection === 'admin' && tab) this.showAdminTab(tab);
                    return;
                }
            }
        } catch (err) {
            console.warn('[Session]', err.message);
            this.showToast("Connexion au serveur impossible. Vérifiez votre réseau.", "warning");
        }
        this.showSection('home-login');
    },

    // Après toute connexion réussie : charge le profil, les données, puis ouvre le bon espace
    openSession: async function(profile = {}) {
        const db = window.vipSupabase;
        let ctx = await db.myContext(profile);
        while (ctx.error === 'profile_required' || ctx.error === 'phone_taken') {
            if (ctx.error === 'phone_taken') await this.showModalAlert(this.errorText('phone_taken'), "Numéro déjà utilisé", "warning");
            profile = await this.askProfile(profile);
            if (!profile) { await db.signOut(); return false; }
            ctx = await db.myContext(profile);
        }
        if (ctx.error) { await db.signOut(); return false; }
        if (ctx.driver && ctx.driver.status === 'suspendu' && !(ctx.user && ctx.user.isAdmin)) {
            await db.signOut();
            this.showModalAlert("Votre accès chauffeur a été suspendu par l'administration VIP Connect. Contactez votre responsable.", "Accès suspendu", "error");
            return false;
        }
        this.applyContext(ctx);
        this.touchActivity();
        await this.loadData();
        this.routeUserDashboard();
        return true;
    },

    askProfile: async function(profile) {
        const firstname = await this.showModalPrompt("Quel est votre prénom ?", profile.firstname || '', "Compléter votre profil");
        if (!firstname) return null;
        const lastname = await this.showModalPrompt("Quel est votre nom ?", profile.lastname || '', "Compléter votre profil");
        if (!lastname) return null;
        const phone = await this.showModalPrompt("Quel est votre numéro de téléphone ?", '', "Compléter votre profil");
        return phone ? { firstname, lastname, phone } : null;
    },

    // Charge uniquement ce que le rôle connecté a le droit de voir.
    // En cas d'échec, l'état précédent est conservé.
    loadData: async function() {
        const db = window.vipSupabase;
        const user = this.state.currentUser;
        let next = {};
        if (!user) return;
        if (this.isAdminUser(user)) {
            const [users, reservations, payments, drivers, trips, sosAlerts, qrPin, takenSeats] = await Promise.all([
                db.fetchUsers(), db.fetchReservations(), db.fetchPayments(), db.fetchDrivers(), db.fetchTrips(),
                db.fetchSosAlerts(), db.getSetting('qr_verification_pin'), db.fetchTakenSeats()
            ]);
            next = { users, reservations, payments, drivers, trips, sosAlerts, qrPin: qrPin || '', takenSeats };
        } else if (user.isDriver) {
            const [reservations, trips] = await Promise.all([db.fetchReservations(), db.fetchTrips()]);
            next = { reservations, trips };
        } else {
            const [reservations, takenSeats] = await Promise.all([db.fetchReservations(), db.fetchTakenSeats()]);
            next = { reservations, takenSeats };
        }
        // L'utilisateur a pu se déconnecter pendant le chargement
        if (this.state.currentUser && this.state.currentUser.authId === user.authId) Object.assign(this.state, next);
    },

    syncWithSupabase: async function(manualTrigger = false) {
        const user = this.state.currentUser;
        if (!user) return false;
        try {
            const ctx = await window.vipSupabase.myContext();
            if (!this.state.currentUser || this.state.currentUser.authId !== user.authId) return false;
            if (ctx.error || (ctx.driver && ctx.driver.status === 'suspendu' && !(ctx.user && ctx.user.isAdmin))) {
                await this.endSession();
                return false;
            }
            this.applyContext(ctx);
            await this.loadData();
            this.refreshCurrentSection();
            if (manualTrigger) this.showToast("Données synchronisées avec succès !", "success");
            return true;
        } catch (err) {
            console.warn('[Synchronisation]', err.message);
            if (manualTrigger) this.showToast("Synchronisation impossible. Vérifiez votre connexion.", "error");
            return false;
        }
    },

    // Met à jour l'écran affiché sans changer de section ni effacer une sélection en cours
    refreshCurrentSection: function() {
        const section = this.state.activeSection;
        this.updateHeaderMenu();
        if (section === 'admin') this.loadAdminData();
        else if (section === 'dashboard') {
            this.updateDashboardKycUI();
            this.renderUserReservations();
            if (!this.state.selectedTime) this.updateDynamicSchedules();
        } else if (section === 'driver') this.renderDriverPassengersList();
        else if (section === 'kyc-verification' && !(this.state.currentUser.tempDocs)) this.renderKYCStatusAlert();
    },

    endSession: async function() {
        this.forgetPage();
        this.clearSession();
        await window.vipSupabase.signOut();
        this.showSection('home-login');
    },

    routeUserDashboard: function() {
        const user = this.state.currentUser;
        if (!user) this.showSection('home-login');
        else if (this.isAdminUser(user)) this.showSection('admin');
        else if (user.isDriver) this.showSection('driver');
        else this.showSection('dashboard');
    },

    handleHomeCta: function() {
        if (this.state.currentUser) this.routeUserDashboard();
        else this.showSection('login');
    },

    setDefaultDateInput: function() {
        const today = this.today();
        const dateInput = document.getElementById('book-date');
        if (dateInput) {
            dateInput.value = today;
            dateInput.min = today;
        }
        const returnInput = document.getElementById('book-return-date');
        if (returnInput) returnInput.min = today;
        const adminDateInput = document.getElementById('admin-vehicle-date');
        if (adminDateInput) adminDateInput.value = today;
    }
};
