/** Console d'administration */
Object.assign(app, {
    loadAdminData: function() {
        this.renderReservationsTable();
        this.filterUsersTable();
        this.renderKycTable();
        this.renderPaymentsTable();
        this.loadAdminVehiclesGrid();
        this.calculateFinanceStats();
        this.updateAdminKycBadge();
        this.updateAdminUsersBadge();
        this.renderDriversTable();
        this.renderAdminTripsHistory();
        this.renderSosAlertsTable();
        this.updateAdminSosBadge();
        const pinInput = document.getElementById('admin-qr-pin-input');
        // Ne pas effacer un code en cours de saisie
        if (pinInput && document.activeElement !== pinInput) pinInput.value = this.state.qrPin;
    },

    startAdminAutoSync: function() {
        if (this.state.adminSyncInterval) clearInterval(this.state.adminSyncInterval);
        // Synchroniser en arrière-plan toutes les 20 secondes quand l'admin est sur la console
        this.state.adminSyncInterval = setInterval(async () => {
            if (this.state.activeSection === 'admin' && this.isAdminUser(this.state.currentUser)) {
                if (window.vipSupabase) {
                    await this.syncWithSupabase(false);
                }
            }
        }, 20000);
    },

    stopAdminAutoSync: function() {
        if (this.state.adminSyncInterval) {
            clearInterval(this.state.adminSyncInterval);
            this.state.adminSyncInterval = null;
        }
    },

    showAdminTab: async function(tabId, tabButton) {
        this.state.activeAdminTab = tabId;
        localStorage.setItem('vip_last_admin_tab', tabId);

        // Mettre à jour l'état actif dans la barre latérale
        const items = document.querySelectorAll('.admin-nav-item');
        items.forEach(i => i.classList.remove('active'));
        if (tabButton && tabButton.classList) {
            tabButton.classList.add('active');
        } else {
            const matching = document.querySelector(`.admin-nav-item[onclick*="'${tabId}'"]`);
            if (matching) matching.classList.add('active');
        }

        // Cacher tous les onglets
        const tabs = ['reservations', 'users', 'kyc', 'finance', 'vehicles', 'drivers', 'trips', 'security'];
        tabs.forEach(id => {
            const el = document.getElementById('admin-tab-' + id);
            if (el) el.classList.add('hidden');
        });
        const targetTab = document.getElementById('admin-tab-' + tabId);
        if (targetTab) targetTab.classList.remove('hidden');

        if (tabId === 'drivers') this.renderDriversTable();
        if (tabId === 'trips') {
            this.renderAdminTripsHistory();
            setTimeout(() => this.initAdminLiveMap(), 180);
        }
        if (tabId === 'security') {
            this.renderSosAlertsTable();
        }

        // Afficher l'onglet actif
        const activeTab = document.getElementById('admin-tab-' + tabId);
        if (activeTab) activeTab.classList.remove('hidden');

        this.loadAdminData();
        this.updateMobileBottomBar();
        await this.syncWithSupabase();
    },

    updateAdminUsersBadge: function() {
        const badge = document.getElementById('admin-users-badge');
        if (!badge || !this.state.users) return;
        badge.innerText = this.state.users.length;
    },

    renderUsersTable: function(filteredUsers = null) {
        const tbody = document.getElementById('table-users-body');
        if (!tbody) return;

        const allUsers = this.state.users || [];
        const usersToDisplay = filteredUsers !== null ? filteredUsers : allUsers;

        // Mettre à jour les statistiques KPI
        const totalCountEl = document.getElementById('admin-users-total-count');
        const approvedCountEl = document.getElementById('admin-users-kyc-approved');
        const pendingCountEl = document.getElementById('admin-users-kyc-pending');
        const adminCountEl = document.getElementById('admin-users-admin-count');

        const approvedCount = allUsers.filter(u => u.kyc && u.kyc.status === 'approved').length;
        const pendingCount = allUsers.filter(u => u.kyc && u.kyc.status === 'pending').length;
        const adminCount = allUsers.filter(u => this.isAdminUser(u)).length;

        if (totalCountEl) totalCountEl.innerText = allUsers.length;
        if (approvedCountEl) approvedCountEl.innerText = approvedCount;
        if (pendingCountEl) pendingCountEl.innerText = pendingCount;
        if (adminCountEl) adminCountEl.innerText = adminCount;
        this.updateAdminUsersBadge();

        if (usersToDisplay.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 25px; color: var(--text-muted);">Aucun utilisateur correspondant trouvé.</td></tr>`;
            return;
        }

        tbody.innerHTML = usersToDisplay.map(u => {
            const isAdmin = this.isAdminUser(u);
            const fullName = `${u.firstname || ''} ${u.lastname || ''}`.trim() || 'Utilisateur VIP';
            const initials = `${(u.firstname || 'U')[0]}${(u.lastname || 'V')[0]}`.toUpperCase();

            // Calcul du nombre de trajets réservés
            const userBookings = this.reservationsOf(u).filter(r => r.paymentStatus !== 'annule');

            // Badge Statut KYC
            let kycBadge = '';
            const kycStatus = u.kyc ? u.kyc.status : 'none';
            if (kycStatus === 'approved') {
                kycBadge = '<span class="badge badge-approved"><i class="fas fa-check-circle"></i> Validé</span>';
            } else if (kycStatus === 'pending') {
                kycBadge = '<span class="badge badge-pending"><i class="fas fa-hourglass-half"></i> En attente</span>';
            } else if (kycStatus === 'rejected') {
                kycBadge = '<span class="badge badge-rejected"><i class="fas fa-times-circle"></i> Rejeté</span>';
            } else {
                kycBadge = '<span class="badge" style="background: rgba(255,255,255,0.06); color: var(--text-muted);"><i class="far fa-circle"></i> Non soumis</span>';
            }

            // Badge Rôle
            const roleBadge = isAdmin
                ? '<span class="badge" style="background: rgba(197, 168, 128, 0.2); color: var(--primary-gold); border: 1px solid rgba(197, 168, 128, 0.4);"><i class="fas fa-shield-alt"></i> Super Admin</span>'
                : '<span class="badge" style="background: rgba(255,255,255,0.05); color: var(--text-white);"><i class="fas fa-user"></i> Voyageur VIP</span>';

            return `
                <tr>
                    <td>
                        <div style="display: flex; align-items: center; gap: 10px; cursor: pointer;" onclick="app.openUserDetailModal(${this.jsArg(u.phone)})" title="Cliquer pour voir la fiche complète">
                            <div style="width: 34px; height: 34px; border-radius: 50%; background: linear-gradient(135deg, rgba(197,168,128,0.3), rgba(197,168,128,0.1)); border: 1px solid rgba(197,168,128,0.4); color: var(--primary-gold); font-weight: 700; font-size: 12px; display: flex; align-items: center; justify-content: center;">
                                ${this.esc(initials)}
                            </div>
                            <div>
                                <strong style="color: var(--text-white); font-size: 14px; text-decoration: underline; text-decoration-color: rgba(197,168,128,0.3);">${this.esc(fullName)}</strong>
                            </div>
                        </div>
                    </td>
                    <td><span style="font-family: monospace; color: var(--text-white);">${this.esc(u.phone)}</span></td>
                    <td><span style="color: var(--text-muted); font-size: 13px;">${this.esc(u.email) || '<em style="color:#666;">Non renseigné</em>'}</span></td>
                    <td>${kycBadge}</td>
                    <td>${roleBadge}</td>
                    <td><span style="font-weight: 700; color: var(--primary-gold);">${userBookings.length} trajet${userBookings.length > 1 ? 's' : ''}</span></td>
                    <td>
                        <button class="btn-outline" style="padding: 6px 12px; font-size: 12px; width: auto;" onclick="app.openUserDetailModal(${this.jsArg(u.phone)})">
                            <i class="fas fa-address-card" style="margin-right: 4px;"></i> Voir fiche
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    filterUsersTable: function() {
        const query = (document.getElementById('admin-search-users') ? document.getElementById('admin-search-users').value : '').toLowerCase().trim();
        const kycFilter = document.getElementById('admin-filter-users-kyc') ? document.getElementById('admin-filter-users-kyc').value : 'all';
        const roleFilter = document.getElementById('admin-filter-users-role') ? document.getElementById('admin-filter-users-role').value : 'all';

        let filtered = (this.state.users || []).filter(u => {
            const fullName = `${u.firstname || ''} ${u.lastname || ''}`.toLowerCase();
            const phone = String(u.phone || '').toLowerCase();
            const email = String(u.email || '').toLowerCase();

            const matchesQuery = !query || fullName.includes(query) || phone.includes(query) || email.includes(query);

            const userKycStatus = u.kyc ? (u.kyc.status || 'none') : 'none';
            const matchesKyc = kycFilter === 'all' || userKycStatus === kycFilter;

            const isAdmin = this.isAdminUser(u);
            const matchesRole = roleFilter === 'all' || (roleFilter === 'admin' && isAdmin) || (roleFilter === 'client' && !isAdmin);

            return matchesQuery && matchesKyc && matchesRole;
        });

        this.renderUsersTable(filtered);
    },

    openUserDetailModal: function(phone) {
        const user = (this.state.users || []).find(u => String(u.phone || '').replace(/[^0-9]/g, '') === String(phone || '').replace(/[^0-9]/g, ''));
        if (!user) {
            this.showToast("Dossier utilisateur introuvable.", "error");
            return;
        }

        this.state.currentInspectingUser = user;

        const fullName = `${user.firstname || ''} ${user.lastname || ''}`.trim() || 'Utilisateur VIP';
        const initials = `${(user.firstname || 'U')[0]}${(user.lastname || 'V')[0]}`.toUpperCase();
        const isAdmin = this.isAdminUser(user);

        // Header
        const avatarEl = document.getElementById('user-detail-avatar');
        if (avatarEl) avatarEl.innerText = initials;

        const nameEl = document.getElementById('user-detail-fullname');
        if (nameEl) nameEl.innerText = fullName;

        const roleBadgeEl = document.getElementById('user-detail-role-badge');
        if (roleBadgeEl) {
            roleBadgeEl.className = 'badge ' + (isAdmin ? 'badge-approved' : '');
            roleBadgeEl.style.background = isAdmin ? 'rgba(197, 168, 128, 0.25)' : 'rgba(255, 255, 255, 0.08)';
            roleBadgeEl.style.color = isAdmin ? 'var(--primary-gold)' : 'var(--text-white)';
            roleBadgeEl.innerText = isAdmin ? 'Super Administrateur' : 'Voyageur VIP';
        }

        const kycStatus = user.kyc ? (user.kyc.status || 'none') : 'none';
        const kycBadgeEl = document.getElementById('user-detail-kyc-badge');
        if (kycBadgeEl) {
            if (kycStatus === 'approved') {
                kycBadgeEl.className = 'badge badge-approved';
                kycBadgeEl.innerText = 'KYC Validé ✓';
            } else if (kycStatus === 'pending') {
                kycBadgeEl.className = 'badge badge-pending';
                kycBadgeEl.innerText = 'KYC En Attente';
            } else if (kycStatus === 'rejected') {
                kycBadgeEl.className = 'badge badge-rejected';
                kycBadgeEl.innerText = 'KYC Rejeté';
            } else {
                kycBadgeEl.className = 'badge';
                kycBadgeEl.style.background = 'rgba(255, 255, 255, 0.08)';
                kycBadgeEl.style.color = 'var(--text-muted)';
                kycBadgeEl.innerText = 'KYC Non Soumis';
            }
        }

        // Coordonnées
        const phoneEl = document.getElementById('user-detail-phone');
        if (phoneEl) phoneEl.innerText = user.phone || 'Non renseigné';

        const emailEl = document.getElementById('user-detail-email');
        if (emailEl) emailEl.innerText = user.email || 'Aucune adresse email';

        // Qualité et KYC
        const docTypeEl = document.getElementById('user-detail-doc-type');
        if (docTypeEl) {
            const dt = user.kyc ? user.kyc.docType : '';
            docTypeEl.innerText = dt === 'passport' ? 'Passeport International' : (dt === 'cni' ? 'Carte Nationale d\'Identité (CNI)' : 'Non renseigné');
        }

        const docNumEl = document.getElementById('user-detail-doc-num');
        if (docNumEl) {
            docNumEl.innerText = (user.kyc && user.kyc.docNumber) ? user.kyc.docNumber : 'Aucun numéro soumis';
        }

        const dobEl = document.getElementById('user-detail-dob');
        if (dobEl) {
            dobEl.innerText = (user.kyc && user.kyc.dob) ? user.kyc.dob : 'Non renseignée';
        }

        // Historique réservations
        const userBookings = this.reservationsOf(user).filter(r => r.paymentStatus !== 'annule').sort((a, b) => (b.date || '').localeCompare(a.date || ''));

        const countEl = document.getElementById('user-detail-res-count');
        if (countEl) countEl.innerText = userBookings.length;

        const totalSpent = userBookings.filter(b => b.paymentStatus === 'paye').reduce((sum, b) => sum + b.amount, 0);
        const spentEl = document.getElementById('user-detail-total-spent');
        if (spentEl) spentEl.innerText = totalSpent.toLocaleString('fr-FR') + ' FCFA';

        const resListEl = document.getElementById('user-detail-reservations-list');
        if (resListEl) {
            if (userBookings.length === 0) {
                resListEl.innerHTML = `<div style="text-align: center; color: var(--text-muted); font-size: 13px; padding: 15px;">Aucune réservation effectuée pour l'instant.</div>`;
            } else {
                resListEl.innerHTML = userBookings.map(b => `
                    <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; background: rgba(255,255,255,0.02); border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 13px;">
                        <div>
                            <strong style="color: var(--primary-gold); font-family: monospace;">${this.esc(b.id)}</strong> &bull;
                            <span style="color: var(--text-white); font-weight: 600;">${this.esc(b.route)}</span>
                            <div style="font-size: 11px; color: var(--text-muted);">${this.esc(b.date)} à ${this.esc(b.time)} &bull; Place : ${this.esc(this.formatSeatLabel(b.seatId))}</div>
                        </div>
                        <div style="text-align: right;">
                            <span style="color: #34d399; font-weight: 700;">${this.amountLabel(b)}</span>
                            <div style="font-size: 10.5px; font-family: monospace; color: var(--text-muted);">${this.paymentBadge(b)} ${this.esc(b.txId)}</div>
                        </div>
                    </div>
                `).join('');
            }
        }

        // Bouton Examiner KYC si le dossier est en attente
        const kycBtn = document.getElementById('user-detail-examine-kyc-btn');
        if (kycBtn) {
            if (kycStatus === 'pending') {
                kycBtn.classList.remove('hidden');
            } else {
                kycBtn.classList.add('hidden');
            }
        }

        const modal = document.getElementById('modal-user-detail');
        if (modal) modal.classList.remove('hidden');
    },

    closeUserDetailModal: function() {
        const modal = document.getElementById('modal-user-detail');
        if (modal) modal.classList.add('hidden');
    },

    openKycFromUserDetail: function() {
        if (!this.state.currentInspectingUser) return;
        const phone = this.state.currentInspectingUser.phone;
        this.closeUserDetailModal();
        this.openKycLightbox(phone);
    },

    // 1. Liste des réservations
    renderReservationsTable: function() {
        const tbody = document.getElementById('table-reservations-body');
        if (!tbody) return;
        const input = document.getElementById('admin-search-res');
        const query = (input ? input.value : '').trim().toLowerCase();
        const list = this.state.reservations
            .filter(r => !query || [r.id, r.passengerName, r.phone, r.route, r.txId].some(v => String(v || '').toLowerCase().includes(query)))
            .sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`));

        if (list.length === 0) {
            tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 30px; color: var(--text-muted);">${this.t(query ? 'admin.no_search_results' : 'admin.no_reservations')}</td></tr>`;
            return;
        }
        const small = 'width:auto;padding:5px 10px;font-size:11.5px;';
        tbody.innerHTML = list.map(r => {
            const open = r.paymentStatus !== 'annule' && !r.boarded;
            const buttons = [
                r.paymentStatus === 'a_payer' ? `<button type="button" class="btn-gold" style="${small}" onclick="app.markReservationPaid(${this.jsArg(r.id)})">Marquer réglé</button>` : '',
                open ? `<button type="button" class="btn-outline" style="${small}border-color:var(--error);color:var(--error);" onclick="app.cancelReservation(${this.jsArg(r.id)})">Annuler</button>` : ''
            ].join('');
            return `
            <tr>
                <td><strong>${this.esc(r.id)}</strong></td>
                <td>${this.esc(r.date)} ${this.state.lang === 'fr' ? 'à' : 'at'} <strong>${this.esc(r.time)}</strong></td>
                <td><i class="fas fa-route" style="color:var(--primary-gold); margin-right:5px;"></i> ${this.esc(r.route)}</td>
                <td>${this.esc(r.passengerName)}</td>
                <td>${this.esc(r.phone)}</td>
                <td>${this.amountLabel(r)}<br><span style="font-family: monospace; font-size:12px; color:var(--primary-gold);">${this.esc(r.txId || '-')}</span></td>
                <td>${r.boarded ? '<span class="badge badge-approved"><i class="fas fa-check-double"></i> A voyagé ✓</span>' : '<span class="badge badge-pending">Non scanné</span>'}</td>
                <td><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">${this.paymentBadge(r)}${buttons}</div></td>
            </tr>`;
        }).join('');
    },

    filterReservationsTable: function() {
        this.renderReservationsTable();
    },

    // Encaissement manuel, en attendant le paiement en ligne
    markReservationPaid: function(resId) {
        this.showModalPrompt(
            `Comment la réservation ${resId} a-t-elle été réglée ? N'enregistrez que l'argent réellement reçu.`,
            "Espèces", "Enregistrer un règlement",
            async (provider) => {
                if (!provider) return;
                let result;
                try { result = await window.vipSupabase.markPaid(resId, provider.slice(0, 60)); } catch (err) { result = { error: 'network' }; }
                if (result.error) {
                    this.showModalAlert(this.errorText(result.error), "Règlement Non Enregistré", "error");
                    return;
                }
                this.showToast(`Règlement enregistré pour ${resId}.`, "success");
                await this.syncWithSupabase();
                const paid = this.state.reservations.filter(r => r.paymentStatus === 'paye' && r.userId
                    && (r.id === resId || r.parentId === resId || `${r.id}-R` === resId));
                for (const r of paid) await this.sendTicketPdfByEmail(r);
            },
            null, "Enregistrer", "Annuler");
    },

    openKycLightbox: async function(userPhone) {
        const lightbox = document.getElementById('lightbox-kyc');
        const user = this.state.users.find(u => u.phone === userPhone);
        if (!lightbox || !user) return;
        this.state.currentReviewUserPhone = userPhone;

        const set = (id, text) => { const el = document.getElementById(id); if (el) el.innerText = text; };
        set('kyc-review-name', `${user.kyc.firstname || user.firstname} ${user.kyc.lastname || user.lastname}`);
        set('kyc-review-phone', user.phone);
        set('kyc-review-email', user.email || 'Email non renseigné');
        set('kyc-review-doc', `N° ${user.kyc.docNumber || 'Non renseigné'}`);
        set('kyc-review-dob', user.kyc.dob || 'Non renseigné');

        const actions = lightbox.querySelector('.kyc-actions');
        if (actions) {
            const status = user.kyc.status;
            const label = status === 'approved' ? this.t('admin.status_approved') : this.t('admin.status_rejected');
            const reject = `<button class="btn-outline" style="border-color: var(--error); color: var(--error);" onclick="app.rejectKyc()">${this.t('admin.lightbox_reject_btn')}</button>`;
            const approve = `<button class="btn-gold" style="width: auto; padding: 12px 30px;" onclick="app.approveKyc()">${this.t('admin.lightbox_approve_btn')}</button>`;
            // Une décision déjà prise reste modifiable
            actions.innerHTML = status === 'pending' ? reject + approve
                : `<span style="color:var(--text-muted); font-size:14px; font-weight:600;"><i class="fas fa-info-circle"></i> ${this.t('admin.lightbox_treated', { status: label })}</span>${status === 'approved' ? reject : approve}`;
        }
        lightbox.classList.remove('hidden');

        const documents = user.kyc.documents || {};
        await Promise.all(['recto', 'verso', 'selfie'].map(async type => {
            const img = document.getElementById(`kyc-img-${type}`);
            if (!img) return;
            img.removeAttribute('src');
            const url = await window.vipSupabase.kycDocumentUrl(documents[type]);
            if (url && this.state.currentReviewUserPhone === userPhone) img.src = url;
        }));
    },

    closeKycLightbox: function() {
        const lightbox = document.getElementById('lightbox-kyc');
        if (lightbox) lightbox.classList.add('hidden');
        ['recto', 'verso', 'selfie'].forEach(type => {
            const img = document.getElementById(`kyc-img-${type}`);
            if (img) img.removeAttribute('src');
        });
        this.state.currentReviewUserPhone = null;
    },

    approveKyc: function() {
        return this.reviewKyc('approved', 'Identité certifiée conforme.');
    },

    rejectKyc: function() {
        const phone = this.state.currentReviewUserPhone;
        this.showModalPrompt(
            "Veuillez indiquer le motif du rejet des documents :",
            "Documents d'identité illisibles ou non conformes.",
            "Motif de Rejet",
            (motif) => this.reviewKyc('rejected', motif || "Documents d'identité illisibles ou non conformes.", phone),
            null, "Confirmer le rejet", "Annuler");
    },

    reviewKyc: async function(status, comments, phone = this.state.currentReviewUserPhone) {
        if (!phone) return;
        let result;
        try { result = await window.vipSupabase.reviewKyc(phone, status, comments); } catch (err) { result = { error: 'network' }; }
        if (result.error) {
            this.showModalAlert(this.errorText(result.error), "Décision Non Enregistrée", "error");
            return;
        }
        this.closeKycLightbox();
        await this.syncWithSupabase();
        const mail = await this.api('notifications/send-kyc-status-email', { phone });
        const decision = status === 'approved' ? 'Dossier approuvé' : 'Dossier rejeté';
        this.showToast(mail.success ? `${decision}. Le client a été prévenu par email.` : `${decision}. Email non envoyé : ${mail.error}`, mail.success ? "success" : "warning");
    },

    // 2. Suivi financier
    renderPaymentsTable: function() {
        const tbody = document.getElementById('table-payments-body');
        if (!tbody) return;
        const sorted = [...this.state.payments].sort((a, b) => b.date.localeCompare(a.date));
        if (sorted.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">${this.t('admin.no_payments')}</td></tr>`;
            return;
        }
        const badges = {
            success: '<span class="badge badge-approved">Encaissé</span>',
            a_rembourser: '<span class="badge badge-rejected">À rembourser</span>',
            simulation: '<span class="badge badge-pending">Ancien test (non encaissé)</span>'
        };
        tbody.innerHTML = sorted.map(p => `
            <tr>
                <td>${this.esc(p.date)}</td>
                <td><span style="font-family: monospace; font-size:13px; color:var(--primary-gold);">${this.esc(p.txId)}</span></td>
                <td>${this.esc(p.passengerName)}</td>
                <td><strong>${this.esc(p.provider)}</strong></td>
                <td>${this.esc(p.phone)}</td>
                <td><strong>${p.amount.toLocaleString('fr-FR')} FCFA</strong></td>
                <td>${badges[p.status] || this.esc(p.status)}</td>
            </tr>`).join('');
    },

    // Seul l'argent réellement encaissé compte dans les revenus
    calculateFinanceStats: function() {
        const received = this.state.payments.filter(p => p.status === 'success');
        const seats = this.activeReservations().length;
        const set = (id, text) => { const el = document.getElementById(id); if (el) el.innerText = text; };
        set('stat-revenue', `${received.reduce((sum, p) => sum + p.amount, 0).toLocaleString('fr-FR')} FCFA`);
        set('stat-tx-count', received.length);
        set('stat-tickets', `${seats} ${this.state.lang === 'fr' ? 'place' : 'seat'}${seats > 1 ? 's' : ''}`);
    },

    saveQrVerificationPin: async function() {
        const pin = document.getElementById('admin-qr-pin-input').value.trim();
        if (!/^\d{4,8}$/.test(pin)) {
            this.showModalAlert("Le code doit comporter de 4 à 8 chiffres (6 recommandés).", "Code Invalide", "warning");
            return;
        }
        try {
            await window.vipSupabase.setSetting('qr_verification_pin', pin);
            this.state.qrPin = pin;
            this.showToast("Nouveau code de vérification enregistré.", "success");
        } catch (err) {
            this.showModalAlert(this.errorText(), "Code Non Enregistré", "error");
        }
    },

    renderKycTable: function() {
        const tbody = document.getElementById('table-kyc-body');
        if (!tbody) return;

        // Filtrer les comptes clients (exclure les administrateurs)
        const clients = this.state.users.filter(u => !this.isAdminUser(u));

        if (clients.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">${this.t('admin.no_kyc_profiles')}</td></tr>`;
            return;
        }

        tbody.innerHTML = clients.map(u => {
            let statusBadge = '';
            let actionBtn = '';

            if (u.kyc.status === 'pending') {
                statusBadge = `<span class="badge badge-pending">${this.t('admin.status_pending')}</span>`;
                actionBtn = `<button class="btn-gold" style="padding: 6px 12px; font-size:12px; width:auto;" onclick="app.openKycLightbox(${this.jsArg(u.phone)})"><i class="fas fa-search-plus"></i> ${this.t('admin.action_examine')}</button>`;
            } else if (u.kyc.status === 'approved') {
                statusBadge = `<span class="badge badge-approved">${this.t('admin.status_approved')}</span>`;
                actionBtn = `<button class="btn-outline" style="padding: 6px 12px; font-size:12px;" onclick="app.openKycLightbox(${this.jsArg(u.phone)})">${this.t('admin.action_view')}</button>`;
            } else if (u.kyc.status === 'rejected') {
                statusBadge = `<span class="badge badge-rejected">${this.t('admin.status_rejected')}</span>`;
                actionBtn = `<button class="btn-outline" style="padding: 6px 12px; font-size:12px; border-color:var(--error); color:var(--error);" onclick="app.openKycLightbox(${this.jsArg(u.phone)})">${this.t('admin.action_reexamine')}</button>`;
            } else {
                statusBadge = `<span class="badge badge-rejected" style="background:none; border: 1px solid var(--border-light); color:var(--text-muted);">${this.t('admin.status_not_submitted')}</span>`;
                actionBtn = `<span style="font-size:12px; color:var(--text-muted);">${this.t('admin.no_documents')}</span>`;
            }

            const recentlyLabel = this.state.lang === 'fr' ? 'Récemment' : 'Recently';
            const emptyLabel = this.state.lang === 'fr' ? '<em style="color:var(--text-muted);">vide</em>' : '<em style="color:var(--text-muted);">empty</em>';

            return `
                <tr>
                    <td>${u.kyc.submittedAt ? this.esc(new Date(u.kyc.submittedAt).toLocaleDateString('fr-FR')) : (u.kyc.dob ? recentlyLabel : 'N/A')}</td>
                    <td><strong>${this.esc(u.firstname)} ${this.esc(u.lastname)}</strong></td>
                    <td>${this.esc(u.phone)}</td>
                    <td>${this.esc(u.kyc.docNumber) || emptyLabel}</td>
                    <td>${this.esc(u.kyc.dob) || emptyLabel}</td>
                    <td>${statusBadge}</td>
                    <td>${actionBtn}</td>
                </tr>
            `;
        }).join('');
    },

    updateAdminKycBadge: function() {
        const badge = document.getElementById('admin-kyc-badge');
        if (!badge) return;

        const pendingCount = this.state.users.filter(u => u.kyc.status === 'pending').length;
        if (pendingCount > 0) {
            badge.innerText = pendingCount;
            badge.style.display = 'inline-block';
        } else {
            badge.style.display = 'none';
        }
    },

    zoomImage: function(img) {
        // Simple zoom en ouvrant l'image dans un nouvel onglet (ou popup)
        if (img.src) window.open(img.src, '_blank', 'noopener');
    },

    loadAdminVehiclesGrid: function() {
        const tbody = document.getElementById('table-vehicles-body');
        const refDate = document.getElementById('admin-vehicle-date').value;
        if (!tbody || !refDate) return;

        const routes = [
            { route: "Douala - Yaoundé", time: "04:30" },
            { route: "Douala - Yaoundé", time: "15:00" },
            { route: "Yaoundé - Douala", time: "10:00" },
            { route: "Yaoundé - Douala", time: "15:00" }
        ];

        tbody.innerHTML = routes.map(r => {
            const passengerCount = this.activeReservations().filter(res =>
                res.date === refDate && res.time === r.time && res.route === r.route
            ).length;

            const vehicleCapacity = 3; // Strictement 3 places par voiture
            const remaining = Math.max(0, vehicleCapacity - passengerCount);

            let statusText = '';
            let trClass = '';

            if (remaining === 0) {
                statusText = `<span class="badge badge-rejected"><i class="fas fa-lock"></i> ${this.t('admin.vehicle_full') || 'Complet (3/3)'}</span>`;
                trClass = 'style="background: rgba(255, 77, 77, 0.04);"';
            } else if (remaining === vehicleCapacity) {
                statusText = `<span class="badge" style="background: rgba(255,255,255,0.06); color:var(--text-white); border: 1px solid rgba(255,255,255,0.1);"><i class="fas fa-check-circle" style="color:#34d399; margin-right:4px;"></i> ${this.t('admin.vehicle_empty') || 'Disponible (03 places)'}</span>`;
            } else {
                statusText = `<span class="badge badge-approved">${this.t('admin.vehicle_open', { count: passengerCount }) || `${passengerCount}/3 places`}</span>`;
            }

            const remainingLabel = this.state.lang === 'fr'
                ? (remaining === 3 ? '03 places par voiture' : (remaining > 0 ? `0${remaining} place${remaining > 1 ? 's' : ''} par voiture` : '0 place (Complet)'))
                : `${remaining} seat${remaining > 1 ? 's' : ''} per vehicle`;

            const passengerLabel = this.state.lang === 'fr'
                ? `${passengerCount} / 3 passager${passengerCount > 1 ? 's' : ''}`
                : `${passengerCount} / 3 passenger${passengerCount > 1 ? 's' : ''}`;

            return `
                <tr ${trClass}>
                    <td><strong>${r.route}</strong></td>
                    <td><span style="font-size:16px; font-weight:700; color:var(--text-white);">${r.time}</span></td>
                    <td><strong style="color:var(--text-white);">${remainingLabel}</strong></td>
                    <td>${passengerLabel}</td>
                    <td>${statusText}</td>
                    <td>
                        <button class="btn-outline" style="padding:6px 12px; font-size:12px; width:auto;" onclick="app.viewVehiclePassengers('${r.route}', '${r.time}', '${refDate}')">
                            <i class="fas fa-users"></i> ${this.t('admin.action_see_list')}
                        </button>
                    </td>
                </tr>
            `;
        }).join('');
    },

    viewVehiclePassengers: function(route, time, date) {
        const passengers = this.activeReservations().filter(res =>
            res.date === date && res.time === time && res.route === route
        );

        if (passengers.length === 0) {
            const noPassMsg = this.state.lang === 'fr'
                ? `Aucun passager enregistré pour la navette ${route} de ${time} du ${date}.`
                : `No passengers registered for shuttle ${route} at ${time} on ${date}.`;
            this.showModalAlert(noPassMsg, "Navette VIP", "info");
            return;
        }

        const seatLabels = this.state.lang === 'fr' ? {
            'front': 'Avant',
            'back_left': 'Arrière Gauche',
            'back_right': 'Arrière Droite'
        } : {
            'front': 'Front',
            'back_left': 'Back Left',
            'back_right': 'Back Right'
        };

        const list = passengers.map((p, index) => `${index + 1}. ${p.passengerName} (${p.phone}) - Véhicule ${p.vehicleId} | Place : ${seatLabels[p.seatId] || 'N/A'} | ${p.paymentStatus === 'paye' ? 'Réglé' : 'À régler'}`).join('\n');

        const listHeader = this.state.lang === 'fr'
            ? `Liste des passagers (${route} du ${date} à ${time}) :\n\n`
            : `Passenger list (${route} on ${date} at ${time}):\n\n`;
        this.showModalAlert(listHeader + list, "Manifeste des Passagers", "info");
    }
});
