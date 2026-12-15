/** Notifications sur le téléphone */
Object.assign(app, {
    initServiceWorkerAndNotifications: function() {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((registration) => {
                registration.update().catch(() => {});
            }).catch((err) => {
                console.warn('⚠️ Service Worker non enregistré:', err.message);
            });

            // Écouter les messages du Service Worker (clic sur notification)
            navigator.serviceWorker.addEventListener('message', (event) => {
                if (event.data && event.data.type === 'NOTIFICATION_CLICKED') {
                    if (event.data.data && event.data.data.resId) {
                        this.showTicketModal(event.data.data.resId);
                    }
                }
            });
        }
    },

    promptNotificationPermissionOnAuth: function() {
        const userKey = this.state.currentUser ? (this.state.currentUser.phone || this.state.currentUser.email || 'default') : 'default';
        const savedPref = localStorage.getItem('vip_notif_pref_' + userKey);
        const sessionPref = sessionStorage.getItem('vip_notif_session_' + userKey);

        // Si l'utilisateur a déjà choisi "Toujours", "Lorsque connecté" ou a déjà répondu pour cette session
        if (savedPref === 'always' || savedPref === 'while_using' || sessionPref) {
            return;
        }

        const modal = document.getElementById('vip-notif-permission-modal');
        if (!modal) return;

        const isFr = this.state.lang === 'fr';
        const titleEl = document.getElementById('notif-perm-title');
        const descEl = document.getElementById('notif-perm-desc');
        const optAlways = document.getElementById('notif-opt-always');
        const optWhile = document.getElementById('notif-opt-while');
        const optOnce = document.getElementById('notif-opt-once');
        const optDeny = document.getElementById('notif-opt-deny');

        if (titleEl) {
            titleEl.innerText = isFr
                ? "Autoriser VIP Connect à vous envoyer des notifications ?"
                : "Allow VIP Connect to send you notifications?";
        }
        if (descEl) {
            descEl.innerText = isFr
                ? "Recevez votre billet officiel, la validation de votre compte et vos alertes de départ sur votre appareil et par email."
                : "Receive your official ticket, account approval and departure alerts on your device and by email.";
        }
        if (optAlways) optAlways.innerText = isFr ? "Toujours autoriser" : "Always allow";
        if (optWhile) optWhile.innerText = isFr ? "Uniquement lorsque je suis connecté à l'application" : "Only while logged into the app";
        if (optOnce) optOnce.innerText = isFr ? "Une seule fois (cette session)" : "Only this time (this session)";
        if (optDeny) optDeny.innerText = isFr ? "Ne pas autoriser" : "Don't allow";

        modal.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
    },

    handleNotifPermissionChoice: async function(choice) {
        const modal = document.getElementById('vip-notif-permission-modal');
        if (modal) modal.classList.add('hidden');
        document.body.style.overflow = '';

        const userKey = this.state.currentUser ? (this.state.currentUser.phone || this.state.currentUser.email || 'default') : 'default';

        if (choice === 'always') {
            localStorage.setItem('vip_notif_pref_' + userKey, 'always');
            sessionStorage.setItem('vip_notif_session_' + userKey, 'allowed');
        } else if (choice === 'while_using') {
            localStorage.setItem('vip_notif_pref_' + userKey, 'while_using');
            sessionStorage.setItem('vip_notif_session_' + userKey, 'allowed');
        } else if (choice === 'once') {
            localStorage.removeItem('vip_notif_pref_' + userKey);
            sessionStorage.setItem('vip_notif_session_' + userKey, 'allowed');
        } else {
            localStorage.setItem('vip_notif_pref_' + userKey, 'deny');
            sessionStorage.setItem('vip_notif_session_' + userKey, 'denied');
            return;
        }

        if ('Notification' in window) {
            try {
                const permission = await Notification.requestPermission();
                if (permission === 'granted') {
                    await this.showPhoneNotification("🔔 VIP Connect - Notifications Activées", {
                        body: "Vous recevrez vos billets et vos rappels de départ directement sur cet appareil.",
                        tag: 'welcome-notif'
                    });
                }
            } catch (err) {
                console.warn('Notification permission notice:', err);
            }
        }
    },

    isUserNotifAllowed: function() {
        const userKey = this.state.currentUser ? (this.state.currentUser.phone || this.state.currentUser.email || 'default') : 'default';
        const savedPref = localStorage.getItem('vip_notif_pref_' + userKey);
        const sessionPref = sessionStorage.getItem('vip_notif_session_' + userKey);
        if (savedPref === 'deny' && sessionPref !== 'allowed') return false;
        if (savedPref === 'while_using' && !this.state.currentUser) return false;
        return true;
    },

    showPhoneNotification: async function(title, options = {}) {
        if (!('Notification' in window) || Notification.permission !== 'granted' || !this.isUserNotifAllowed()) {
            return false;
        }

        const notifOptions = {
            body: options.body || '',
            icon: options.icon || '/images/vip_connect_logo.png',
            badge: options.badge || '/images/vip_connect_logo.png',
            tag: options.tag || 'vip-connect-general',
            renotify: true,
            data: options.data || {},
            vibrate: options.vibrate || [200, 100, 200, 100, 200]
        };

        if (navigator.vibrate) {
            try { navigator.vibrate(notifOptions.vibrate); } catch (e) {}
        }

        try {
            if (navigator.serviceWorker && navigator.serviceWorker.ready) {
                const reg = await navigator.serviceWorker.ready;
                if (reg && reg.showNotification) {
                    await reg.showNotification(title, notifOptions);
                    return true;
                }
            }
        } catch (err) {
            console.warn('[SW Notification] Fallback vers standard:', err);
        }

        try {
            new Notification(title, notifOptions);
            return true;
        } catch (err) {
            console.warn('[Notification API] Erreur affichage:', err);
            return false;
        }
    },

    notifyBookingConfirmed: function(r) {
        if (!('Notification' in window) || Notification.permission !== 'granted') return;
        this.showPhoneNotification("🎫 Place VIP Connect réservée", {
            body: `${this.formatSeatLabel(r.seatId)}, ${r.route}, le ${r.date} à ${r.time}.`,
            tag: 'booking-' + r.id,
            data: { resId: r.id }
        });
    },

    // Rappels à l'écran quand l'application est ouverte.
    // Les emails de rappel partent du serveur (api/cron/reminders.js), application fermée ou non.
    startDepartureReminderEngine: function() {
        setTimeout(() => this.checkTravelReminders(), 3000);
        setInterval(() => this.checkTravelReminders(), 45000);
    },

    checkTravelReminders: async function() {
        const user = this.state.currentUser;
        if (!user || user.isDriver) return;
        for (const r of this.reservationsOf(user)) {
            if (r.paymentStatus === 'annule' || r.boarded) continue;
            const minutes = (this.departureDate(r.date, r.time) - Date.now()) / 60000;
            if (!(minutes > 0 && minutes <= 120)) continue;
            const kind = minutes <= 60 ? '1h' : '2h';
            const key = `vip_reminder_${r.id}_${kind}`;
            if (localStorage.getItem(key)) continue;
            const shown = await this.showPhoneNotification(
                kind === '1h' ? "🚨 Départ dans moins d'une heure" : "⏰ Départ dans moins de 2 heures",
                { body: `${r.route} à ${r.time}. Présentez-vous à l'agence 15 minutes avant, avec votre billet.`, tag: `reminder-${r.id}-${kind}`, data: { resId: r.id } });
            if (shown) localStorage.setItem(key, '1');
        }
    }
});
