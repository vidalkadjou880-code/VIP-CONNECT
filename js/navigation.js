/** Sections, menu et barre mobile */
Object.assign(app, {
    toggleMobileMenu: function() {
        const nav = document.getElementById('navLinks');
        const toggleIcon = document.querySelector('.mobile-menu-toggle i');
        if (nav) {
            nav.classList.toggle('mobile-active');
            if (nav.classList.contains('mobile-active')) {
                if (toggleIcon) toggleIcon.className = 'fas fa-times';
            } else {
                if (toggleIcon) toggleIcon.className = 'fas fa-bars';
            }
        }
    },

    togglePasswordVisibility: function(inputId) {
        const input = document.getElementById(inputId);
        if (input) {
            input.type = input.type === 'password' ? 'text' : 'password';
        }
    },

    toggleRegisterPasswordsVisibility: function() {
        const p1 = document.getElementById('reg-password');
        const p2 = document.getElementById('reg-password-confirm');
        if (p1 && p2) {
            const newType = p1.type === 'password' ? 'text' : 'password';
            p1.type = newType;
            p2.type = newType;
        }
    },

    showSection: function(sectionId) {
        // Chaque espace exige le rôle correspondant (la base vérifie de son côté)
        const user = this.state.currentUser;
        if (['dashboard', 'kyc-verification'].includes(sectionId) && !user) sectionId = 'login';
        if (sectionId === 'admin' && !this.isAdminUser(user)) sectionId = user ? 'dashboard' : 'login';
        if (sectionId === 'dashboard' && user && user.isDriver) sectionId = 'driver';
        if (sectionId === 'driver' && !this.state.currentDriver) sectionId = user ? 'dashboard' : 'login';

        // Fermer le menu mobile s'il est ouvert
        const nav = document.getElementById('navLinks');
        if (nav) {
            nav.classList.remove('mobile-active');
            const toggleIcon = document.querySelector('.mobile-menu-toggle i');
            if (toggleIcon) toggleIcon.className = 'fas fa-bars';
        }

        // Cacher toutes les sections
        const sections = ['home-login', 'login', 'register', 'verify-otp', 'forgot-password', 'kyc-verification', 'dashboard', 'admin', 'reviews', 'driver', 'driver-setup'];
        sections.forEach(id => {
            const el = document.getElementById('sec-' + id);
            if (el) el.classList.add('hidden');
        });

        // Afficher la section demandée
        const activeSection = document.getElementById('sec-' + sectionId);
        if (activeSection) {
            activeSection.classList.remove('hidden');
            window.scrollTo(0, 0);
        }

        // Enregistrer la section active
        this.state.activeSection = sectionId;
        if (user && ['dashboard', 'kyc-verification', 'reviews', 'admin', 'driver'].includes(sectionId)) localStorage.setItem('vip_last_section', sectionId);

        // Réinitialiser les sélections temporaires
        this.state.selectedTime = null;
        this.state.selectedVehicleId = null;
        this.state.selectedSeatId = null;

        // Mettre à jour l'état actif dans l'entête et traduire la page
        this.translatePage(true);

        this.stopAdminAutoSync();

        // Action spécifique par section
        if (sectionId === 'home-login') {
            setTimeout(() => this.initHomeMap(), 150);
            this.loadReviews();
        } else if (sectionId === 'dashboard') {
            this.updateDynamicSchedules();
            this.updateDashboardKycUI();
            this.renderUserReservations();
            setTimeout(() => this.initDashboardLiveMap(), 180);
        } else if (sectionId === 'admin') {
            this.loadAdminData();
            this.startAdminAutoSync();
        } else if (sectionId === 'driver') {
            setTimeout(() => this.initDriverSpace(), 180);
        } else if (sectionId === 'kyc-verification') {
            this.renderKYCStatusAlert();
            this.handleDocTypeChange();
        } else if (sectionId === 'reviews') {
            this.loadReviews();
        }

        // Mettre à jour la barre de navigation smartphone
        this.updateMobileBottomBar();
    },

    updateHeaderMenu: function() {
        const nav = document.getElementById('navLinks');
        if (!nav) return;

        const user = this.state.currentUser;

        if (!user) {
            // Menu visiteur
            const activeHome = document.getElementById('sec-home-login') && !document.getElementById('sec-home-login').classList.contains('hidden') ? 'active' : '';
            const activeReviews = document.getElementById('sec-reviews') && !document.getElementById('sec-reviews').classList.contains('hidden') ? 'active' : '';
            const activeRegister = document.getElementById('sec-register') && !document.getElementById('sec-register').classList.contains('hidden') ? 'active' : '';
            const activeLogin = document.getElementById('sec-login') && !document.getElementById('sec-login').classList.contains('hidden') ? 'active' : '';

            nav.innerHTML = `
                <button class="nav-btn ${activeHome}" onclick="app.showSection('home-login')">${this.t('nav.home')}</button>
                <button class="nav-btn ${activeReviews}" onclick="app.showSection('reviews')">${this.t('nav.reviews')}</button>
                <button class="nav-btn nav-btn-outline-gold ${activeRegister}" onclick="app.showSection('register')">${this.t('nav.register')}</button>
                <button class="nav-btn nav-btn-highlight-small ${activeLogin}" onclick="app.showSection('login')">${this.t('nav.login')}</button>
            `;
        } else if (this.isAdminUser(user)) {
            // Menu Admin avec accès direct Console + Espace Navette
            const activeAdmin = this.state.activeSection === 'admin' ? 'active' : '';
            const activeDash = this.state.activeSection === 'dashboard' ? 'active' : '';
            nav.innerHTML = `
                <button class="nav-btn ${activeAdmin}" onclick="app.showSection('admin')" style="color: var(--primary-gold); font-weight: 700;">
                    <i class="fas fa-user-shield" style="margin-right:5px;"></i> ${this.t('admin.console_title') || 'Console Admin'}
                </button>
                <button class="nav-btn ${activeDash}" onclick="app.showSection('dashboard')">
                    <i class="fas fa-car" style="margin-right:5px;"></i> Espace Navette
                </button>
                <button class="nav-btn" onclick="app.showSection('reviews')">${this.t('nav.reviews')}</button>
                <button class="nav-btn" onclick="app.handleLogout()"><i class="fas fa-sign-out-alt"></i> ${this.t('nav.logout')}</button>
            `;
        } else if (user.isDriver) {
            nav.innerHTML = `
                <button class="nav-btn ${this.state.activeSection === 'driver' ? 'active' : ''}" onclick="app.showSection('driver')">Espace Chauffeur</button>
                <button class="nav-btn ${this.state.activeSection === 'reviews' ? 'active' : ''}" onclick="app.showSection('reviews')">${this.t('nav.reviews')}</button>
                <button class="nav-btn" onclick="app.handleLogout()"><i class="fas fa-sign-out-alt"></i> ${this.t('nav.logout')}</button>
            `;
        } else {
            // Menu Client
            let kycBadge = '';
            if (user.kyc && user.kyc.status === 'approved') {
                kycBadge = `<span class="badge badge-approved" style="font-size:9px; vertical-align:middle; margin-left:5px;"><i class="fas fa-check-circle"></i> ${this.t('admin.status_approved')}</span>`;
            } else if (user.kyc && user.kyc.status === 'pending') {
                kycBadge = `<span class="badge badge-pending" style="font-size:9px; vertical-align:middle; margin-left:5px;"><i class="fas fa-clock"></i> ${this.t('admin.status_pending')}</span>`;
            } else {
                kycBadge = `<span class="badge badge-rejected" style="font-size:9px; vertical-align:middle; margin-left:5px;"><i class="fas fa-times-circle"></i> ${this.t(user.kyc && user.kyc.status === 'rejected' ? 'admin.status_rejected' : 'admin.status_not_submitted')}</span>`;
            }

            const activeHome = document.getElementById('sec-dashboard') && !document.getElementById('sec-dashboard').classList.contains('hidden') ? 'active' : '';
            const activeReviews = document.getElementById('sec-reviews') && !document.getElementById('sec-reviews').classList.contains('hidden') ? 'active' : '';

            nav.innerHTML = `
                <button class="nav-btn ${activeHome}" onclick="app.routeUserDashboard()">${this.t('nav.home')}</button>
                <button class="nav-btn ${activeReviews}" onclick="app.showSection('reviews')">${this.t('nav.reviews')}</button>
                <div class="user-menu">
                    <div class="user-avatar" title="${this.esc(user.firstname)} ${this.esc(user.lastname)}">
                        ${this.esc(user.firstname.charAt(0))}${this.esc(user.lastname.charAt(0))}
                    </div>
                    <span style="font-size: 14px; font-weight: 500; color: var(--text-white);">${this.esc(user.firstname)} ${kycBadge}</span>
                    <button class="nav-btn" onclick="app.handleLogout()" style="margin-left:10px;"><i class="fas fa-sign-out-alt"></i></button>
                </div>
            `;
        }

        // Mettre à jour la barre de navigation smartphone
        this.updateMobileBottomBar();
    },

    updateMobileBottomBar: function() {
        const bar = document.getElementById('mobileBottomBar');
        if (!bar) return;

        const user = this.state.currentUser;
        const currentSec = this.state.activeSection || 'home-login';
        const currentAdminTab = this.state.activeAdminTab || 'reservations';

        if (!user) {
            // Mode Visiteur non connecté
            bar.innerHTML = `
                <button class="mob-tab-btn ${currentSec === 'home-login' ? 'active' : ''}" onclick="app.showSection('home-login')">
                    <i class="fas fa-home"></i>
                    <span>${this.t('nav.home') || 'Accueil'}</span>
                </button>
                <button class="mob-tab-btn ${currentSec === 'reviews' ? 'active' : ''}" onclick="app.showSection('reviews')">
                    <i class="fas fa-star"></i>
                    <span>${this.t('nav.reviews') || 'Avis'}</span>
                </button>
                <button class="mob-tab-btn ${currentSec === 'register' ? 'active' : ''}" onclick="app.showSection('register')">
                    <i class="fas fa-user-plus"></i>
                    <span>${this.t('nav.register') || 'S\'inscrire'}</span>
                </button>
                <button class="mob-tab-btn mob-tab-highlight ${currentSec === 'login' ? 'active' : ''}" onclick="app.showSection('login')">
                    <i class="fas fa-sign-in-alt"></i>
                    <span>${this.t('nav.login') || 'Connexion'}</span>
                </button>
            `;
        } else if (this.isAdminUser(user)) {
            // Mode Super Administrateur
            const pendingKycCount = (this.state.users || []).filter(u => u.kyc && u.kyc.status === 'pending').length;
            const usersCount = (this.state.users || []).length;
            const isTabActive = (tabId) => (currentSec === 'admin' && currentAdminTab === tabId) ? 'active' : '';

            bar.innerHTML = `
                <button class="mob-tab-btn ${isTabActive('reservations')}" onclick="app.showSection('admin'); app.showAdminTab('reservations');">
                    <i class="fas fa-bookmark"></i>
                    <span>Résas</span>
                </button>
                <button class="mob-tab-btn ${isTabActive('users')}" onclick="app.showSection('admin'); app.showAdminTab('users');">
                    <i class="fas fa-users"></i>
                    <span>Clients</span>
                    ${usersCount > 0 ? `<span class="mob-badge" style="background: rgba(197, 168, 128, 0.45); color: #fff;">${usersCount}</span>` : ''}
                </button>
                <button class="mob-tab-btn ${isTabActive('kyc')}" onclick="app.showSection('admin'); app.showAdminTab('kyc');">
                    <i class="fas fa-user-check"></i>
                    <span>KYC</span>
                    ${pendingKycCount > 0 ? `<span class="mob-badge">${pendingKycCount}</span>` : ''}
                </button>
                <button class="mob-tab-btn ${isTabActive('finance')}" onclick="app.showSection('admin'); app.showAdminTab('finance');">
                    <i class="fas fa-money-bill-wave"></i>
                    <span>Finances</span>
                </button>
                <button class="mob-tab-btn ${currentSec === 'dashboard' ? 'active' : ''}" onclick="app.showSection('dashboard')" title="Basculer vers l'Espace Navette Voyageur">
                    <i class="fas fa-car"></i>
                    <span>Navette</span>
                </button>
            `;
        } else if (user.isDriver) {
            bar.innerHTML = `
                <button class="mob-tab-btn ${currentSec === 'driver' ? 'active' : ''}" onclick="app.showSection('driver')">
                    <i class="fas fa-car-side"></i>
                    <span>Mes voyages</span>
                </button>
                <button class="mob-tab-btn ${currentSec === 'reviews' ? 'active' : ''}" onclick="app.showSection('reviews')">
                    <i class="fas fa-star"></i>
                    <span>Avis</span>
                </button>
                <button class="mob-tab-btn" onclick="app.handleLogout()">
                    <i class="fas fa-sign-out-alt"></i>
                    <span>Quitter</span>
                </button>
            `;
        } else {
            // Mode Voyageur VIP Connect
            bar.innerHTML = `
                <button class="mob-tab-btn ${currentSec === 'dashboard' ? 'active' : ''}" onclick="app.showSection('dashboard')">
                    <i class="fas fa-car-side"></i>
                    <span>Réserver</span>
                </button>
                <button class="mob-tab-btn" onclick="app.showSection('dashboard'); setTimeout(() => { const el = document.querySelector('.user-reservations-panel'); if (el) el.scrollIntoView({ behavior: 'smooth' }); }, 120);">
                    <i class="fas fa-ticket-alt"></i>
                    <span>Billets</span>
                </button>
                <button class="mob-tab-btn ${currentSec === 'reviews' ? 'active' : ''}" onclick="app.showSection('reviews')">
                    <i class="fas fa-star"></i>
                    <span>Avis</span>
                </button>
                <button class="mob-tab-btn ${currentSec === 'kyc-verification' ? 'active' : ''}" onclick="app.showSection('kyc-verification')">
                    <i class="fas fa-id-card"></i>
                    <span>Mon KYC</span>
                </button>
                <button class="mob-tab-btn" onclick="app.handleLogout()">
                    <i class="fas fa-sign-out-alt"></i>
                    <span>Quitter</span>
                </button>
            `;
        }
    },

    updateDashboardKycUI: function() {
        const user = this.state.currentUser;
        if (!user) return;
        const banner = document.getElementById('kyc-banner');
        if (banner) {
            if (user.kyc.status === 'approved') {
                banner.classList.add('hidden');
            } else {
                banner.classList.remove('hidden');
            }
        }
    }
});
