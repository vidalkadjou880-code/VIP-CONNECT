/** Traductions français / anglais */
Object.assign(app, {
    initLanguage: function() {
        const savedLang = localStorage.getItem('vip_lang');
        if (savedLang === 'fr' || savedLang === 'en') {
            this.state.lang = savedLang;
        } else {
            this.state.lang = 'fr';
        }
    },

    loadTranslations: async function() {
        try {
            const [fr, en] = await Promise.all(['fr', 'en'].map(async lang => {
                const response = await fetch(`locales/${lang}.json`);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                return response.json();
            }));
            this.state.translations = { fr, en };
        } catch (error) {
            // La page garde alors ses textes français d'origine
            console.warn('[Traductions]', error.message);
        }
    },

    t: function(key, params = {}) {
        const lang = this.state.lang;
        const keys = key.split('.');
        let value = this.state.translations[lang];

        for (const k of keys) {
            if (value && value[k] !== undefined) {
                value = value[k];
            } else {
                return key; // Retourne la clé par défaut si non trouvé
            }
        }

        // Remplacement des paramètres (ex. {amount})
        if (typeof value === 'string') {
            Object.keys(params).forEach(p => {
                value = value.replace(new RegExp(`\\{${p}\\}`, 'g'), params[p]);
            });
        }

        return value;
    },

    translatePage: function(isFromShowSection = false) {
        // Traduire les éléments ayant data-i18n
        document.querySelectorAll('[data-i18n]').forEach(el => {
            const key = el.dataset.i18n;
            const text = this.t(key);
            if (text !== key) {
                if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
                    el.value = text;
                } else {
                    el.innerHTML = text;
                }
            }
        });

        // Traduire les placeholders ayant data-i18n-placeholder
        document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
            const key = el.dataset.i18nPlaceholder;
            const text = this.t(key);
            if (text !== key) {
                el.placeholder = text;
            }
        });

        // Activer la classe CSS sur le sélecteur de langue dans le header
        document.querySelectorAll('.lang-btn').forEach(btn => {
            btn.classList.remove('active');
        });
        const activeBtn = document.getElementById(`lang-${this.state.lang}`);
        if (activeBtn) activeBtn.classList.add('active');

        // Mettre à jour l'entête
        this.updateHeaderMenu();

        // Ré-afficher les éléments dynamiques si la langue change à la volée (pas depuis showSection)
        if (isFromShowSection) return;
        const sectionId = this.state.activeSection;
        if (sectionId === 'dashboard') {
            const { selectedTime, selectedVehicleId, selectedSeatId } = this.state;
            const route = document.getElementById('book-route').value;
            const date = document.getElementById('book-date').value;
            this.updateDynamicSchedules();
            if (selectedTime) this.renderVehicles(date, selectedTime, route);
            if (selectedVehicleId) {
                const card = document.querySelectorAll('.vehicle-card')[selectedVehicleId - 1];
                if (card) card.classList.add('selected');
                this.renderSeatMap(selectedVehicleId, date, selectedTime, route);
            }
            const seat = selectedSeatId && document.querySelector(`.seat[data-seat="${selectedSeatId}"]`);
            if (seat) this.selectSeat(seat, selectedSeatId, selectedVehicleId);
            this.updateDashboardKycUI();
            this.renderUserReservations();
        } else if (sectionId === 'admin') {
            this.loadAdminData();
        } else if (sectionId === 'kyc-verification') {
            this.renderKYCStatusAlert();
            this.handleDocTypeChange();
        } else if (sectionId === 'reviews' || sectionId === 'home-login') {
            this.renderReviews();
        }

        if (this.state.currentReviewUserPhone) this.openKycLightbox(this.state.currentReviewUserPhone);
        if (this.state.selectedPaymentDetails) this.openPaymentModal();
    },

    changeLanguage: function(lang) {
        if (lang === 'fr' || lang === 'en') {
            this.state.lang = lang;
            localStorage.setItem('vip_lang', lang);
            this.translatePage();
            this.showToast(this.state.lang === 'fr' ? 'Langue modifiée en Français.' : 'Language changed to English.', 'info');
        }
    }
});
