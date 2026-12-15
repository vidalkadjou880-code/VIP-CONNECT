/** Messages et fenêtres de dialogue */
Object.assign(app, {
    showToast: function(message, type = 'info') {
        // Supprimer d'anciennes toasts
        const existingToasts = document.querySelectorAll('.toast');
        existingToasts.forEach(t => t.remove());

        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;

        let icon = '<i class="fas fa-info-circle" style="color: var(--primary-gold); font-size: 16px;"></i>';
        if (type === 'success') icon = '<i class="fas fa-check-circle" style="color: #34d399; font-size: 16px;"></i>';
        else if (type === 'error') icon = '<i class="fas fa-exclamation-triangle" style="color: #f87171; font-size: 16px;"></i>';
        else if (type === 'warning') icon = '<i class="fas fa-triangle-exclamation" style="color: #fbbf24; font-size: 16px;"></i>';

        toast.innerHTML = `
            ${icon}
            <span style="font-size:14px; font-weight:500; color: #ffffff;">${this.esc(message)}</span>
        `;

        document.body.appendChild(toast);

        // Faire disparaître après 2.5 secondes
        setTimeout(() => {
            toast.style.animation = 'fadeOut 0.25s ease-out forwards';
            setTimeout(() => {
                toast.remove();
            }, 250);
        }, 4000);
    },

    _dialogCallbacks: null,

    initDialogKeyListeners: function() {
        document.addEventListener('keydown', (e) => {
            const overlay = document.getElementById('vip-modal-dialog');
            if (!overlay || overlay.classList.contains('hidden')) return;

            if (e.key === 'Escape') {
                this.handleDialogCancel();
            } else if (e.key === 'Enter') {
                const inputContainer = document.getElementById('vip-dialog-input-container');
                const isInputActive = inputContainer && !inputContainer.classList.contains('hidden');
                const inputEl = document.getElementById('vip-dialog-input');
                if (!isInputActive || document.activeElement === inputEl) {
                    e.preventDefault();
                    this.handleDialogConfirm();
                }
            }
        });

        // Remplacement de window.alert par la modale VIP
        window.alert = (msg) => {
            this.showModalAlert(String(msg));
        };
    },

    openCustomDialog: function(options = {}) {
        const {
            title = "VIP Connect",
            message = "",
            type = "info", // "info", "success", "error", "warning"
            confirmText = "D'accord",
            cancelText = null,
            showInput = false,
            inputPlaceholder = "",
            inputValue = "",
            onConfirm = null,
            onCancel = null
        } = options;

        this._dialogCallbacks = { onConfirm, onCancel, showInput };

        const overlay = document.getElementById('vip-modal-dialog');
        const titleEl = document.getElementById('vip-dialog-title');
        const messageEl = document.getElementById('vip-dialog-message');
        const iconContainer = document.getElementById('vip-dialog-icon-container');
        const inputContainer = document.getElementById('vip-dialog-input-container');
        const inputEl = document.getElementById('vip-dialog-input');
        const btnCancel = document.getElementById('vip-dialog-btn-cancel');
        const btnConfirm = document.getElementById('vip-dialog-btn-confirm');

        if (!overlay) return;

        if (titleEl) titleEl.innerText = title;
        if (messageEl) messageEl.innerText = message;

        // Configurer l'icône selon le type
        if (iconContainer) {
            iconContainer.className = `vip-dialog-icon icon-${type}`;
            let iconHtml = '<i class="fas fa-info-circle"></i>';
            if (type === 'success') iconHtml = '<i class="fas fa-circle-check"></i>';
            else if (type === 'error') iconHtml = '<i class="fas fa-circle-exclamation"></i>';
            else if (type === 'warning') iconHtml = '<i class="fas fa-triangle-exclamation"></i>';
            iconContainer.innerHTML = iconHtml;
        }

        // Champ input (Prompt)
        if (inputContainer && inputEl) {
            if (showInput) {
                inputContainer.classList.remove('hidden');
                inputEl.placeholder = inputPlaceholder;
                inputEl.value = inputValue;
                setTimeout(() => inputEl.focus(), 150);
            } else {
                inputContainer.classList.add('hidden');
                inputEl.value = '';
            }
        }

        // Bouton Annuler (strictement masqué par défaut si non demandé)
        if (btnCancel) {
            if (cancelText) {
                btnCancel.classList.remove('hidden');
                btnCancel.style.display = 'inline-flex';
                btnCancel.innerText = cancelText;
            } else {
                btnCancel.classList.add('hidden');
                btnCancel.style.display = 'none';
            }
        }

        // Bouton Confirmer (largeur 100% si bouton unique)
        if (btnConfirm) {
            btnConfirm.innerText = confirmText;
            btnConfirm.style.width = cancelText ? 'auto' : '100%';
        }

        // Afficher l'overlay
        overlay.classList.remove('hidden');
        document.body.style.overflow = 'hidden';
    },

    closeCustomDialog: function() {
        const overlay = document.getElementById('vip-modal-dialog');
        if (overlay) overlay.classList.add('hidden');
        document.body.style.overflow = '';
        if (this._dialogCallbacks && typeof this._dialogCallbacks.onCancel === 'function') {
            this._dialogCallbacks.onCancel();
        }
        this._dialogCallbacks = null;
    },

    handleDialogConfirm: function() {
        const inputEl = document.getElementById('vip-dialog-input');
        const val = inputEl ? inputEl.value.trim() : '';
        const cb = this._dialogCallbacks ? this._dialogCallbacks.onConfirm : null;

        const overlay = document.getElementById('vip-modal-dialog');
        if (overlay) overlay.classList.add('hidden');
        document.body.style.overflow = '';
        this._dialogCallbacks = null;

        if (typeof cb === 'function') {
            cb(val);
        }
    },

    handleDialogCancel: function() {
        const cb = this._dialogCallbacks ? this._dialogCallbacks.onCancel : null;
        const overlay = document.getElementById('vip-modal-dialog');
        if (overlay) overlay.classList.add('hidden');
        document.body.style.overflow = '';
        this._dialogCallbacks = null;

        if (typeof cb === 'function') {
            cb();
        }
    },

    showModalAlert: function(message, title = "VIP Connect", type = "info", onConfirm = null) {
        return new Promise((resolve) => {
            this.openCustomDialog({
                title: title,
                message: message,
                type: type,
                confirmText: "D'accord",
                cancelText: null,
                showInput: false,
                onConfirm: () => {
                    if (onConfirm) onConfirm();
                    resolve(true);
                },
                onCancel: () => {
                    if (onConfirm) onConfirm();
                    resolve(true);
                }
            });
        });
    },

    showModalConfirm: function(message, title = "Confirmation", onConfirm = null, onCancel = null, confirmText = "Confirmer", cancelText = "Annuler") {
        return new Promise((resolve) => {
            this.openCustomDialog({
                title: title,
                message: message,
                type: "warning",
                confirmText: confirmText,
                cancelText: cancelText,
                showInput: false,
                onConfirm: () => {
                    if (onConfirm) onConfirm();
                    resolve(true);
                },
                onCancel: () => {
                    if (onCancel) onCancel();
                    resolve(false);
                }
            });
        });
    },

    showModalPrompt: function(message, defaultValue = "", title = "Saisie requise", onConfirm = null, onCancel = null, confirmText = "Valider", cancelText = "Annuler") {
        return new Promise((resolve) => {
            this.openCustomDialog({
                title: title,
                message: message,
                type: "info",
                confirmText: confirmText,
                cancelText: cancelText,
                showInput: true,
                inputValue: defaultValue,
                inputPlaceholder: "Votre texte ici...",
                onConfirm: (val) => {
                    if (onConfirm) onConfirm(val);
                    resolve(val);
                },
                onCancel: () => {
                    if (onCancel) onCancel();
                    resolve(null);
                }
            });
        });
    }
});
