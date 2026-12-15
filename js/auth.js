/** Connexion, inscription et mot de passe oublié */
Object.assign(app, {
    MIN_PASSWORD: 8,
    _authBusy: false,

    // Évite que l'écoute de session et un formulaire ouvrent la session deux fois
    withAuth: async function(fn) {
        if (this._authBusy) return;
        this._authBusy = true;
        try {
            await fn();
        } catch (err) {
            console.warn('[Connexion]', err.message);
            this.showModalAlert(this.errorText(), "Connexion impossible", "error");
        } finally {
            this._authBusy = false;
        }
    },

    listenForSupabaseAuth: function() {
        if (!window.vipSupabase || !window.vipSupabase.client) return;
        window.vipSupabase.client.auth.onAuthStateChange((event, session) => {
            // Hors du rappel : supabase-js interdit d'y attendre ses propres appels
            setTimeout(() => {
                if (this._authBusy) return;
                const current = this.state.currentUser;
                if (event === 'SIGNED_OUT' && current) {
                    this.clearSession();
                    this.showSection('home-login');
                } else if (event === 'SIGNED_IN' && session) {
                    if (!current) this.withAuth(() => this.openSession());
                    else if (current.authId !== session.user.id) window.location.reload();
                }
            }, 0);
        });
    },

    handleLogin: async function(event) {
        if (event) event.preventDefault();
        const identifier = document.getElementById('login-identifier').value.trim();
        const password = document.getElementById('login-password').value;
        if (!identifier || !password) {
            this.showModalAlert("Veuillez renseigner votre identifiant (téléphone ou email) et votre mot de passe.", "Champs Requis", "warning");
            return;
        }
        await this.withAuth(async () => {
            const db = window.vipSupabase;
            let result;
            if (identifier.includes('@')) {
                result = await db.signIn(this.normalizeEmail(identifier), password);
            } else {
                result = await this.api('auth/login', { phone: identifier, password });
                if (result.success) result = await db.setSession({ access_token: result.access_token, refresh_token: result.refresh_token });
            }
            if (!result.success) {
                const invalid = /invalid.*credentials/i.test(result.error || '');
                this.showModalAlert(
                    invalid
                        ? "Identifiant ou mot de passe incorrect.\n\nSi votre compte date d'avant la mise à jour de sécurité, cliquez sur « Mot de passe oublié » pour choisir un nouveau mot de passe."
                        : `Connexion impossible : ${result.error}`,
                    "Échec de Connexion", "error");
                return;
            }
            if (await this.openSession()) {
                document.getElementById('form-login').reset();
                this.welcome();
            }
        });
    },

    welcome: function() {
        const user = this.state.currentUser;
        this.showModalAlert(`Bienvenue ${user.firstname} ! Vous êtes connecté à VIP Connect.`, "Connexion Réussie", "success",
            () => this.promptNotificationPermissionOnAuth());
    },

    checkNewPassword: function(password, confirmation) {
        if (password.length < this.MIN_PASSWORD) {
            this.showModalAlert(`Le mot de passe doit comporter au moins ${this.MIN_PASSWORD} caractères.`, "Mot de Passe Trop Court", "warning");
            return false;
        }
        if (password !== confirmation) {
            this.showModalAlert("Les deux mots de passe saisis ne sont pas identiques.", "Mots de Passe Différents", "error");
            return false;
        }
        return true;
    },

    handleRegister: async function(event) {
        if (event) event.preventDefault();
        const value = id => document.getElementById(id).value;
        const firstname = value('reg-firstname').trim();
        const lastname = value('reg-lastname').trim();
        const email = this.normalizeEmail(value('reg-email'));
        const phone = this.normalizePhone(value('reg-phone'));
        const password = value('reg-password');
        if (!firstname || !lastname || !email.includes('@') || phone.length < 8 || !password) {
            this.showModalAlert("Veuillez remplir correctement tous les champs pour créer votre compte VIP.", "Champs Incomplets", "warning");
            return;
        }
        if (!this.checkNewPassword(password, value('reg-password-confirm'))) return;
        await this.startCodeVerification({ email, password, profile: { firstname, lastname, phone } });
    },

    // Le mot de passe reste en mémoire et n'est enregistré qu'une fois l'email vérifié
    startCodeVerification: async function(pending) {
        const result = await window.vipSupabase.sendCode(pending.email, pending.profile);
        if (!result.success) {
            this.showModalAlert(`Le code n'a pas pu être envoyé : ${result.error}`, "Envoi Impossible", "error");
            return;
        }
        this._pendingCode = pending;
        document.getElementById('otp-target-display').innerText = pending.email;
        document.querySelectorAll('.otp-digit').forEach(input => {
            input.value = '';
            input.classList.remove('filled');
        });
        this.showSection('verify-otp');
        this.startOtpCountdown(60);
        this.showModalAlert(
            `Un code de sécurité à 6 chiffres a été envoyé à :\n${pending.email}\n\nConsultez votre boîte de réception (et vos spams), puis saisissez le code.`,
            "Code de Sécurité Envoyé", "info");
    },

    resendOtpCode: async function() {
        if (!this._pendingCode) return;
        const { email, profile } = this._pendingCode;
        const result = await window.vipSupabase.sendCode(email, profile);
        if (result.success) {
            this.startOtpCountdown(60);
            this.showToast(`Nouveau code envoyé à ${email}.`, "success");
        } else {
            this.showModalAlert(`Le code n'a pas pu être envoyé : ${result.error}`, "Envoi Impossible", "warning");
        }
    },

    cancelOtpVerification: function() {
        if (this.state.otpTimerInterval) clearInterval(this.state.otpTimerInterval);
        this._pendingCode = null;
        this.showSection('login');
    },

    handleVerifyOtpSubmit: async function(event) {
        if (event) event.preventDefault();
        const pending = this._pendingCode;
        if (!pending) {
            this.showModalAlert("Session de vérification expirée. Veuillez recommencer.", "Session Expirée", "warning");
            this.showSection('login');
            return;
        }
        const code = Array.from(document.querySelectorAll('.otp-digit')).map(i => i.value.trim()).join('');
        if (code.length !== 6) {
            this.showModalAlert("Veuillez saisir le code complet à 6 chiffres.", "Code Incomplet", "warning");
            return;
        }
        const btn = document.getElementById('btn-validate-otp');
        btn.disabled = true;
        await this.withAuth(async () => {
            const ok = await this.finishCodeVerification(pending, code);
            if (!ok) return;
            if (this.state.otpTimerInterval) clearInterval(this.state.otpTimerInterval);
            this._pendingCode = null;
            document.getElementById('form-register').reset();
            this.welcome();
        });
        btn.disabled = false;
    },

    // Vérifie le code, enregistre le mot de passe et ouvre la session
    finishCodeVerification: async function({ email, password, profile }, code) {
        const db = window.vipSupabase;
        const verified = await db.verifyCode(email, code);
        if (!verified.success) {
            this.showModalAlert("Le code est incorrect ou a expiré. Vérifiez le dernier email reçu ou demandez un nouveau code.", "Code Invalide", "error");
            return false;
        }
        const saved = await db.setPassword(password);
        const opened = await this.openSession(profile);
        if (!saved.success) {
            await this.showModalAlert(`Votre email est vérifié, mais le mot de passe a été refusé : ${saved.error}\n\nUtilisez « Mot de passe oublié » pour en choisir un autre.`, "Mot de Passe Non Enregistré", "warning");
        }
        return opened && saved.success;
    },

    handleForgotRequestOtp: async function(event) {
        if (event) event.preventDefault();
        const email = this.normalizeEmail(document.getElementById('forgot-identifier').value);
        if (!email.includes('@')) {
            this.showModalAlert("Veuillez renseigner l'adresse email de votre compte.", "Email Requis", "warning");
            return;
        }
        const btn = document.getElementById('btn-forgot-send');
        btn.disabled = true;
        const result = await window.vipSupabase.sendCode(email);
        btn.disabled = false;
        if (!result.success) {
            this.showModalAlert(`Le code n'a pas pu être envoyé : ${result.error}`, "Envoi Impossible", "warning");
            return;
        }
        this._forgotEmail = email;
        document.getElementById('form-forgot-step1').classList.add('hidden');
        document.getElementById('form-forgot-step2').classList.remove('hidden');
        document.getElementById('forgot-target-display').innerText = email;
        document.getElementById('forgot-otp-code').focus();
    },

    handleForgotBackToStep1: function() {
        document.getElementById('form-forgot-step2').classList.add('hidden');
        document.getElementById('form-forgot-step1').classList.remove('hidden');
    },

    handleForgotResetSubmit: async function(event) {
        if (event) event.preventDefault();
        const code = document.getElementById('forgot-otp-code').value.trim();
        const password = document.getElementById('forgot-new-password').value;
        if (!this._forgotEmail || code.length !== 6) {
            this.showModalAlert("Veuillez saisir le code à 6 chiffres reçu par email.", "Code Requis", "warning");
            return;
        }
        if (!this.checkNewPassword(password, document.getElementById('forgot-confirm-password').value)) return;
        await this.withAuth(async () => {
            if (!await this.finishCodeVerification({ email: this._forgotEmail, password }, code)) return;
            this._forgotEmail = null;
            this.handleForgotBackToStep1();
            document.getElementById('form-forgot-step1').reset();
            document.getElementById('form-forgot-step2').reset();
            this.showModalAlert("Votre nouveau mot de passe est enregistré. Vous êtes connecté.", "Mot de Passe Mis à Jour", "success");
        });
    },

    handleLogout: function() {
        this.showModalConfirm(
            "Êtes-vous certain de vouloir vous déconnecter de votre compte VIP Connect ?",
            "Confirmation de Déconnexion",
            async () => {
                await this.stopDriverTripTrackingIfActive();
                await this.endSession();
                this.showToast(this.t('toasts.logout_success'), 'info');
            },
            null, "Oui, me déconnecter", "Annuler");
    },

    initOtpInputs: function() {
        const inputs = document.querySelectorAll('.otp-digit');
        if (!inputs || inputs.length === 0) return;

        inputs.forEach((input, index) => {
            input.addEventListener('input', (e) => {
                const val = e.target.value.replace(/[^0-9]/g, '');
                e.target.value = val;
                if (val) {
                    input.classList.add('filled');
                    if (index < inputs.length - 1) {
                        inputs[index + 1].focus();
                    }
                } else {
                    input.classList.remove('filled');
                }

                const allDigits = Array.from(inputs).map(i => i.value).join('');
                if (allDigits.length === 6) {
                    this.handleVerifyOtpSubmit();
                }
            });

            input.addEventListener('keydown', (e) => {
                if (e.key === 'Backspace' && !input.value && index > 0) {
                    inputs[index - 1].focus();
                }
            });

            input.addEventListener('paste', (e) => {
                e.preventDefault();
                const pasteData = (e.clipboardData || window.clipboardData).getData('text').trim();
                const digitsOnly = pasteData.replace(/[^0-9]/g, '');
                if (digitsOnly.length >= 6) {
                    for (let i = 0; i < 6; i++) {
                        inputs[i].value = digitsOnly[i];
                        inputs[i].classList.add('filled');
                    }
                    inputs[5].focus();
                    this.handleVerifyOtpSubmit();
                }
            });
        });
    },

    startOtpCountdown: function(seconds) {
        if (this.state.otpTimerInterval) clearInterval(this.state.otpTimerInterval);
        let remaining = seconds;
        const countdownEl = document.getElementById('otp-countdown');
        const timerText = document.getElementById('otp-timer-text');
        const resendBtn = document.getElementById('btn-resend-otp');

        if (countdownEl) countdownEl.innerText = `${remaining}s`;
        if (timerText) timerText.classList.remove('hidden');
        if (resendBtn) resendBtn.classList.add('hidden');

        this.state.otpTimerInterval = setInterval(() => {
            remaining--;
            if (countdownEl) countdownEl.innerText = `${remaining}s`;
            if (remaining <= 0) {
                clearInterval(this.state.otpTimerInterval);
                if (timerText) timerText.classList.add('hidden');
                if (resendBtn) resendBtn.classList.remove('hidden');
            }
        }, 1000);
    }
});
