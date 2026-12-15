/** Choix du départ, du siège et réservations du client */
Object.assign(app, {
    handleTripTypeChange: function() {
        const tripType = document.querySelector('input[name="trip-type"]:checked').value;
        const returnDateGroup = document.getElementById('return-date-group');
        const returnDateInput = document.getElementById('book-return-date');
        const returnTimeInput = document.getElementById('book-return-time');

        if (tripType === 'roundtrip') {
            returnDateGroup.classList.remove('hidden');
            returnDateInput.required = true;
            if(returnTimeInput) returnTimeInput.required = true;
            this.updateReturnTimeOptions();
        } else {
            returnDateGroup.classList.add('hidden');
            returnDateInput.required = false;
            returnDateInput.value = '';

            if(returnTimeInput) {
                returnTimeInput.required = false;
                returnTimeInput.value = '';
            }
        }

        // Update price on the submit button if a seat is already selected
        const selectedSeat = document.querySelector('.seat.selected');
        const paymentContainer = document.getElementById('payment-info-container');
        if (selectedSeat && paymentContainer && !paymentContainer.classList.contains('hidden')) {
            const amount = tripType === 'roundtrip' ? '35 000' : '20 000';
            const btnPay = document.getElementById('btn-book-action');
            if (btnPay) {
                btnPay.innerText = this.t('dashboard.book_pay_btn', { amount: amount });
            }
        }
    },

    updateReturnTimeOptions: function() {
        const routeSelect = document.getElementById('book-route');
        const returnTimeInput = document.getElementById('book-return-time');
        if (!routeSelect || !returnTimeInput) return;
        const route = routeSelect.value;
        // Si l'aller est Douala - Yaoundé, le retour part de Yaoundé (10:00 et 15:00)
        // Si l'aller est Yaoundé - Douala, le retour part de Douala (04:30 et 15:00)
        const returnTimes = (route === "Douala - Yaoundé") ? ["10:00", "15:00"] : ["04:30", "15:00"];
        const currentVal = returnTimeInput.value;
        const placeholderText = this.t('dashboard.book_return_time_placeholder') || 'Heure';
        returnTimeInput.innerHTML = `<option value="" disabled ${!returnTimes.includes(currentVal) ? 'selected' : ''} data-i18n="dashboard.book_return_time_placeholder">${placeholderText}</option>` +
            returnTimes.map(t => `<option value="${t}" ${currentVal === t ? 'selected' : ''}>${t}</option>`).join('');
    },

    updateDynamicSchedules: function() {
        const routeSelect = document.getElementById('book-route');
        const dateInput = document.getElementById('book-date');
        const container = document.getElementById('schedules-container');
        const btnBook = document.getElementById('btn-book-action');

        this.updateReturnTimeOptions();

        if (!routeSelect || !dateInput || !container) return;

        const route = routeSelect.value;
        const dateStr = dateInput.value;

        if (!dateStr) {
            container.innerHTML = `<div style="text-align: center; color: var(--text-muted); font-size:14px; padding: 20px;">${this.t('dashboard.schedule_choose_day')}</div>`;
            if (btnBook) btnBook.disabled = true;
            return;
        }

        // Récupérer les créneaux par rapport à l'itinéraire
        // Douala -> Yaoundé : 04h30, 15h00
        // Yaoundé -> Douala : 10h00, 15h00
        let baseTimes = [];
        if (route === "Douala - Yaoundé") {
            baseTimes = ["04:30", "15:00"];
        } else {
            baseTimes = ["10:00", "15:00"];
        }

        let html = '';
        let availableSchedulesCount = 0;

        baseTimes.forEach(time => {
            const isPast = this.departureDate(dateStr, time) <= new Date();

            // Calculer le nombre de places réservées sur ce créneau
            const bookingsCount = this.state.takenSeats.filter(res =>
                res.date === dateStr && res.time === time && res.route === route
            ).length;

            const capacityLeft = Math.max(0, 3 - bookingsCount); // 3 places au total (1 véhicule de 3 places)

            // Génération de la carte horaire
            if (isPast) {
                // Règle métier : n'afficher que les départs restants de la journée
                return;
            }

            availableSchedulesCount++;

            let statusClass = 'status-available';
            let statusText = this.t('dashboard.schedule_available');
            let cardClass = this.state.selectedTime === time ? 'selected' : '';
            let disabledAttr = '';

            if (capacityLeft === 0) {
                statusClass = 'status-full';
                statusText = this.t('dashboard.schedule_full');
                cardClass = 'disabled';
                disabledAttr = 'data-disabled="true"';
            }

            html += `
                <div class="schedule-card ${cardClass}" ${disabledAttr} data-time="${time}" onclick="app.selectSchedule(this)">
                    <div class="schedule-time">${time}</div>
                    <div class="schedule-info">
                        <span class="schedule-status ${statusClass}">${statusText}</span>
                    </div>
                </div>
            `;
        });

        if (btnBook) btnBook.disabled = availableSchedulesCount === 0;
        if (availableSchedulesCount === 0) {
            container.innerHTML = `<div class="alert-box alert-warning" style="margin-bottom:0; text-align:center;">${this.t('dashboard.schedule_no_departures')}</div>`;
        } else {
            container.innerHTML = html;
        }
    },

    selectSchedule: function(card) {
        if (card.dataset.disabled === "true") return;

        // Dé-sélectionner les autres
        const cards = document.querySelectorAll('.schedule-card');
        cards.forEach(c => c.classList.remove('selected'));

        // Sélectionner
        card.classList.add('selected');

        // Afficher la sélection des véhicules
        const route = document.getElementById('book-route').value;
        const date = document.getElementById('book-date').value;
        const time = card.dataset.time;

        // Enregistrer la sélection
        this.state.selectedTime = time;
        this.state.selectedVehicleId = null;
        this.state.selectedSeatId = null;

        // Réinitialiser les étapes suivantes
        const seatContainer = document.getElementById('seat-selection-container');
        if (seatContainer) seatContainer.classList.add('hidden');

        const paymentContainer = document.getElementById('payment-info-container');
        if (paymentContainer) paymentContainer.classList.add('hidden');

        this.renderVehicles(date, time, route);
    },

    renderVehicles: function(date, time, route) {
        const container = document.getElementById('vehicle-selection-container');
        const grid = document.getElementById('vehicles-container');
        if (!container || !grid) return;

        let html = '';

        for (let i = 1; i <= 1; i++) {
            const bookings = this.state.takenSeats.filter(res =>
                res.date === date && res.time === time && res.route === route && res.vehicleId === i
            );

            const capacityLeft = 3 - bookings.length;

            // Vérifier si le véhicule précédent est rempli
            let isLocked = false;
            if (i > 1) {
                const prevBookings = this.state.takenSeats.filter(res =>
                    res.date === date && res.time === time && res.route === route && res.vehicleId === (i - 1)
                );
                if (prevBookings.length < 3) {
                    isLocked = true;
                }
            }

            let cardClass = '';
            let onClick = `onclick="app.selectVehicle(this, ${i})"`;

            let seatsHtml = '';
            if (this.state.lang === 'fr') {
                seatsHtml = `${capacityLeft} place${capacityLeft > 1 ? 's' : ''} libre${capacityLeft > 1 ? 's' : ''}`;
            } else {
                seatsHtml = `${capacityLeft} free seat${capacityLeft > 1 ? 's' : ''}`;
            }

            let iconHtml = `<i class="fas fa-car"></i>`;

            if (isLocked) {
                cardClass = 'locked disabled';
                onClick = '';
                seatsHtml = this.state.lang === 'fr' ? 'Fermé' : 'Closed';
                iconHtml = `<i class="fas fa-lock"></i>`;
            } else if (capacityLeft <= 0) {
                cardClass = 'disabled';
                onClick = '';
                seatsHtml = this.t('dashboard.schedule_full');
            }

            const vehicleLabel = this.state.lang === 'fr' ? `Véhicule ${i}` : `Vehicle ${i}`;

            html += `
                <div class="vehicle-card ${cardClass}" ${onClick}>
                    ${iconHtml}
                    <div class="vehicle-name">${vehicleLabel}</div>
                    <div class="vehicle-seats">${seatsHtml}</div>
                </div>
            `;
        }

        grid.innerHTML = html;
        container.classList.remove('hidden');
    },

    selectVehicle: function(card, vehicleId) {
        const cards = document.querySelectorAll('.vehicle-card');
        cards.forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');

        const route = document.getElementById('book-route').value;
        const date = document.getElementById('book-date').value;

        const selectedCard = document.querySelector('.schedule-card.selected');
        if (!selectedCard) return;
        const time = selectedCard.dataset.time;

        // Enregistrer la sélection
        this.state.selectedVehicleId = vehicleId;
        this.state.selectedSeatId = null;

        // Hide payment initially when vehicle changes
        const paymentContainer = document.getElementById('payment-info-container');
        if (paymentContainer) paymentContainer.classList.add('hidden');

        this.renderSeatMap(vehicleId, date, time, route);
    },

    renderSeatMap: function(vehicleId, date, time, route) {
        const container = document.getElementById('seat-selection-container');
        const mapContainer = document.getElementById('seat-map-container');
        if (!container || !mapContainer) return;

        const bookings = this.state.takenSeats.filter(res =>
            res.date === date && res.time === time && res.route === route && res.vehicleId === vehicleId
        );

        const bookedSeats = bookings.map(b => b.seatId);

        const renderSeat = (seatId, label) => {
            const isBooked = bookedSeats.includes(seatId);
            const seatClass = isBooked ? 'disabled' : '';
            const onClick = isBooked ? '' : `onclick="app.selectSeat(this, '${seatId}', ${vehicleId})"`;
            return `
                <div class="seat ${seatClass}" ${onClick} data-seat="${seatId}">
                    <i class="fas fa-user"></i>
                </div>
            `;
        };

        const html = `
            <div class="car-interior">
                <div class="car-dashboard"></div>
                <div class="car-row front">
                    <div class="seat driver"><i class="fas fa-steering-wheel"></i></div>
                    ${renderSeat('front', 'Avant')}
                </div>
                <div class="car-row">
                    ${renderSeat('back_left', 'Arrière Gauche')}
                    ${renderSeat('back_right', 'Arrière Droite')}
                </div>
            </div>
        `;

        mapContainer.innerHTML = html;
        container.classList.remove('hidden');
    },

    selectSeat: function(seatEl, seatId, vehicleId) {
        if (seatEl.classList.contains('disabled') || seatEl.classList.contains('driver')) return;

        const seats = document.querySelectorAll('.seat');
        seats.forEach(s => s.classList.remove('selected'));
        seatEl.classList.add('selected');

        // Save selection temporarily to state or DOM
        seatEl.dataset.selectedVehicle = vehicleId;

        // Enregistrer la sélection
        this.state.selectedSeatId = seatId;

        // Show payment section
        const paymentContainer = document.getElementById('payment-info-container');
        if (paymentContainer) {
            paymentContainer.classList.remove('hidden');
            const phoneInput = document.getElementById('book-phone');
            const ownPhone = this.state.currentUser ? this.normalizePhone(this.state.currentUser.phone) : '';
            if (phoneInput && !phoneInput.value && /^6\d{8}$/.test(ownPhone)) phoneInput.value = ownPhone;

            // Translate booking payment button text
            const tripTypeEl = document.querySelector('input[name="trip-type"]:checked');
            const amount = (tripTypeEl && tripTypeEl.value === 'roundtrip') ? '35 000' : '20 000';
            const btnPay = document.getElementById('btn-book-action');
            if (btnPay) {
                btnPay.innerText = this.t('dashboard.book_pay_btn', { amount: amount });
            }
        }
    },

    handleBookingSubmit: function(event) {
        if (event) event.preventDefault();

        if (!this.state.currentUser) {
            this.showModalAlert("Vous devez être connecté à votre compte pour réserver un trajet VIP Connect.", "Connexion Requise", "warning");
            this.showSection('login');
            return;
        }

        if (this.state.currentUser.kyc.status !== 'approved') {
            this.showModalAlert("Votre vérification d'identité (KYC) doit être validée avant de pouvoir effectuer une réservation de navette.", "Vérification KYC Requise", "warning");
            this.showSection('kyc-verification');
            return;
        }

        const routeEl = document.getElementById('book-route');
        const dateEl = document.getElementById('book-date');
        const phoneEl = document.getElementById('book-phone');
        const route = routeEl ? routeEl.value : '';
        const date = dateEl ? dateEl.value : '';
        const phone = phoneEl ? this.normalizePhone(phoneEl.value) : '';
        const tripTypeEl = document.querySelector('input[name="trip-type"]:checked');
        const tripType = tripTypeEl ? tripTypeEl.value : 'oneway';
        const returnDateEl = document.getElementById('book-return-date');
        const returnTimeEl = document.getElementById('book-return-time');
        const returnDate = returnDateEl ? returnDateEl.value : '';
        const returnTime = returnTimeEl ? returnTimeEl.value : '';

        if (!date) {
            this.showModalAlert("Veuillez sélectionner une date de départ valide.", "Date Requise", "warning");
            return;
        }

        if (tripType === 'roundtrip') {
            if (!returnDate) {
                this.showModalAlert("Veuillez sélectionner une date de retour pour le trajet aller-retour.", "Date de Retour Requise", "warning");
                return;
            }
            if (!returnTime) {
                this.showModalAlert("Veuillez sélectionner une heure de départ pour le retour.", "Heure de Retour Requise", "warning");
                return;
            }
        }

        // Récupérer le créneau horaire sélectionné
        const selectedCard = document.querySelector('.schedule-card.selected');
        if (!selectedCard) {
            this.showModalAlert("Veuillez choisir un horaire de départ parmi les navettes disponibles.", "Horaire Non Sélectionné", "warning");
            return;
        }
        const time = selectedCard.dataset.time;

        if (!/^6\d{8}$/.test(phone)) {
            this.showModalAlert("Saisissez un numéro camerounais à 9 chiffres commençant par 6 (ex : 699112233).", "Numéro Invalide", "error");
            return;
        }

        // Récupérer la place sélectionnée
        const selectedSeat = document.querySelector('.seat.selected');
        if (!selectedSeat) {
            this.showModalAlert("Veuillez sélectionner un siège disponible dans l'un des véhicules VIP affichés.", "Siège Requis", "warning");
            return;
        }
        const seatId = selectedSeat.dataset.seat;
        const vehicleId = parseInt(selectedSeat.dataset.selectedVehicle, 10);

        // Prix affiché ; le montant enregistré est fixé par la base
        const amount = tripType === 'roundtrip' ? 35000 : 20000;
        this.state.selectedPaymentDetails = {
            route: route,
            date: date,
            time: time,
            phone: phone,
            amount: amount,
            vehicleId: vehicleId,
            seatId: seatId,
            tripType: tripType,
            returnDate: tripType === 'roundtrip' ? returnDate : null,
            returnTime: tripType === 'roundtrip' ? returnTime : null
        };

        // Récapitulatif à confirmer
        this.openPaymentModal();
    },

    openPaymentModal: function() {
        const details = this.state.selectedPaymentDetails;
        if (!details) return;
        let when = `${details.date} à ${details.time}`;
        if (details.returnDate) when += ` | ${this.state.lang === 'fr' ? 'Retour' : 'Return'} : ${details.returnDate} à ${details.returnTime}`;
        document.getElementById('summary-route').innerText = details.route;
        document.getElementById('summary-datetime').innerText = when;
        document.getElementById('summary-seat').innerText = this.formatSeatLabel(details.seatId);
        document.getElementById('summary-amount').innerText = `${details.amount.toLocaleString('fr-FR')} FCFA`;
        document.getElementById('modal-payment').classList.remove('hidden');
    },

    closePaymentModal: function() {
        document.getElementById('modal-payment').classList.add('hidden');
        this.state.selectedPaymentDetails = null;
    },

    // Enregistre la réservation sur le serveur, qui vérifie le siège et fixe le prix.
    // Le paiement en ligne se branchera ici une fois l'agrégateur choisi (voir README).
    confirmBooking: async function() {
        const details = this.state.selectedPaymentDetails;
        const btn = document.getElementById('btn-confirm-booking');
        if (!details || btn.disabled) return;
        btn.disabled = true;
        let result;
        try {
            result = await window.vipSupabase.createBooking(details);
        } catch (err) {
            console.warn('[Réservation]', err.message);
            result = { error: 'network' };
        }
        btn.disabled = false;

        if (result.error) {
            this.closePaymentModal();
            await this.syncWithSupabase();
            this.resetBookingSelection();
            this.showModalAlert(
                result.error === 'network'
                    ? "La connexion a été interrompue. Vérifiez « Mes réservations » avant de recommencer."
                    : this.errorText(result.error),
                "Réservation Non Confirmée", "warning");
            return;
        }

        this.closePaymentModal();
        document.getElementById('form-booking').reset();
        this.setDefaultDateInput();
        this.handleTripTypeChange();
        this.resetBookingSelection();
        this.state.reservations.push(...result.reservations);
        this.renderUserReservations();
        const outbound = result.reservations.find(r => !r.parentId);
        this.showTicketModal(outbound.id);
        this.showToast(this.t('toasts.booking_success', { resId: outbound.id }), "success");
        this.notifyBookingConfirmed(outbound);
        for (const r of result.reservations) await this.sendTicketPdfByEmail(r, true);
        this.syncWithSupabase();
    },

    resetBookingSelection: function() {
        this.state.selectedTime = null;
        this.state.selectedVehicleId = null;
        this.state.selectedSeatId = null;
        ['vehicle-selection-container', 'seat-selection-container', 'payment-info-container'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add('hidden');
        });
        this.updateDynamicSchedules();
    },

    cancelReservation: function(resId) {
        this.showModalConfirm(
            `Annuler la réservation ${resId} ? Le siège sera libéré${resId.endsWith('-R') ? ', ainsi que celui de l\'aller' : ''}.`,
            "Annuler la réservation",
            async () => {
                let result;
                try { result = await window.vipSupabase.cancelBooking(resId); } catch (err) { result = { error: 'network' }; }
                if (result.error) this.showModalAlert(this.errorText(result.error), "Annulation Impossible", "error");
                else this.showToast("Réservation annulée.", "success");
                this.syncWithSupabase();
            },
            null, "Oui, annuler", "Retour");
    },

    paymentBadge: function(r) {
        if (r.paymentStatus === 'paye') return '<span class="badge badge-approved">Réglé ✓</span>';
        if (r.paymentStatus === 'annule') return '<span class="badge badge-rejected">Annulé</span>';
        return '<span class="badge badge-pending">À régler</span>';
    },

    amountLabel: function(r) {
        return r.tripType === 'return' ? "Inclus dans l'aller-retour" : `${r.amount.toLocaleString('fr-FR')} FCFA`;
    },

    tripTypeLabel: function(r) {
        if (r.tripType === 'roundtrip') return this.t('ticket.type_roundtrip');
        if (r.tripType === 'return') return 'Retour';
        return this.t('ticket.type_oneway');
    },

    renderUserReservations: function() {
        const container = document.getElementById('user-reservations-list');
        if (!container) return;
        const user = this.state.currentUser;
        const bookings = user ? this.reservationsOf(user).sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`)) : [];
        if (bookings.length === 0) {
            container.innerHTML = `
                <div style="background: rgba(255,255,255,0.02); border: 1px dashed rgba(197, 168, 128, 0.3); border-radius: 12px; padding: 30px 20px; text-align: center; color: var(--text-muted);">
                    <i class="fas fa-ticket-alt" style="font-size: 32px; color: var(--primary-gold); margin-bottom: 12px; display: block;"></i>
                    <p style="margin: 0 0 6px 0; font-size: 15px; color: var(--text-white); font-weight: 600;">Aucune réservation enregistrée</p>
                    <span style="font-size: 13px;">Réservez votre premier trajet ci-dessus pour obtenir votre billet.</span>
                </div>`;
            return;
        }
        container.innerHTML = bookings.map(b => {
            const cancelled = b.paymentStatus === 'annule';
            const canCancel = b.paymentStatus === 'a_payer' && !b.boarded && this.departureDate(b.date, b.time) > new Date();
            return `
                <div style="background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(197, 168, 128, 0.3); border-radius: 12px; padding: 18px 20px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 14px; margin-bottom: 12px;${cancelled ? ' opacity: 0.6;' : ''}">
                    <div>
                        <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 6px; flex-wrap: wrap;">
                            <strong style="color: var(--primary-gold); font-size: 15px; font-family: monospace;">${this.esc(b.id)}</strong>
                            ${this.paymentBadge(b)}
                            <span style="font-size: 11px; background: rgba(197, 168, 128, 0.15); color: var(--primary-gold); padding: 2px 8px; border-radius: 4px; font-weight: 600;">${this.tripTypeLabel(b)}</span>
                            <span style="font-size: 13px; font-weight: 700; color: var(--text-white);">${this.amountLabel(b)}</span>
                        </div>
                        <div style="font-size: 15px; color: var(--text-white); font-weight: 600;">
                            <i class="fas fa-route" style="color: var(--primary-gold); margin-right: 6px;"></i> ${this.esc(b.route)}
                        </div>
                        <div style="font-size: 12px; color: var(--text-muted); margin-top: 5px; display: flex; gap: 15px; flex-wrap: wrap;">
                            <span><i class="far fa-calendar-alt" style="color: var(--primary-gold); margin-right: 4px;"></i> Départ : <strong>${this.esc(b.date)}</strong> à <strong>${this.esc(b.time)}</strong></span>
                            <span><i class="fas fa-chair" style="color: var(--primary-gold); margin-right: 4px;"></i> Siège : <strong>${this.esc(this.formatSeatLabel(b.seatId))}</strong></span>
                        </div>
                    </div>
                    ${cancelled ? '' : `
                    <div class="user-res-card-actions" style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
                        <button class="btn-gold" style="width: auto; padding: 8px 14px; font-size: 12px; font-weight: 700;" onclick="app.showTicketModal(${this.jsArg(b.id)})">
                            <i class="fas fa-file-pdf" style="margin-right: 5px;"></i> Billet PDF
                        </button>
                        <button class="btn-outline" style="width: auto; padding: 8px 12px; font-size: 12px;" onclick="app.resendTicketEmail(${this.jsArg(b.id)})">
                            <i class="fas fa-envelope" style="margin-right: 5px;"></i> Email
                        </button>
                        ${canCancel ? `<button class="btn-outline" style="width: auto; padding: 8px 12px; font-size: 12px; border-color: var(--error); color: var(--error);" onclick="app.cancelReservation(${this.jsArg(b.id)})">Annuler</button>` : ''}
                    </div>`}
                </div>`;
        }).join('');
    },

    formatSeatLabel: function(seatId) {
        if (seatId === 'front') return this.state.lang === 'fr' ? 'Avant (Place 1)' : 'Front (Seat 1)';
        if (seatId === 'back_left') return this.state.lang === 'fr' ? 'Arrière Gauche (Place 2)' : 'Back Left (Seat 2)';
        if (seatId === 'back_right') return this.state.lang === 'fr' ? 'Arrière Droite (Place 3)' : 'Back Right (Seat 3)';
        return seatId || 'Siège Confirmé';
    }
});
