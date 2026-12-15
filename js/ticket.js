/** Billet à l'écran, en PDF et par email */
Object.assign(app, {
    // Textes du billet, communs à l'écran, au PDF et à l'email
    ticketView: function(r) {
        const names = r.passengerName.trim().split(/\s+/);
        const paid = r.paymentStatus === 'paye';
        const cancelled = r.paymentStatus === 'annule';
        return {
            resId: r.id,
            firstname: names[0] || '',
            lastname: names.slice(1).join(' ') || '-',
            phone: r.phone,
            route: r.route,
            ticketType: this.tripTypeLabel(r),
            depDate: r.date,
            depTime: r.time,
            retDate: r.returnDate || '',
            retTime: r.returnTime || '',
            seat: this.formatSeatLabel(r.seatId),
            vehicle: `Véhicule VIP ${r.vehicleId}`,
            amount: this.amountLabel(r),
            amountTitle: paid ? 'Montant réglé' : 'Montant à régler',
            txId: r.txId || '-',
            payDate: r.paidAt ? new Date(r.paidAt).toLocaleString('fr-FR', { timeZone: 'Africa/Douala', dateStyle: 'short', timeStyle: 'short' }) : '-',
            provider: r.paymentProvider || 'À définir',
            paid,
            status: cancelled ? 'Annulé' : (paid ? 'Réglé ✓' : 'À régler avant le départ'),
            badge: cancelled ? 'RÉSERVATION ANNULÉE' : (paid ? '✓ PAIEMENT VALIDÉ' : 'PLACE RÉSERVÉE, À RÉGLER'),
            color: cancelled ? '#b91c1c' : (paid ? '#137333' : '#b45309'),
            background: cancelled ? '#fee2e2' : (paid ? '#e6f4ea' : '#fef3c7')
        };
    },

    ticketUrl: function(resId) {
        return `${window.location.origin}/verify-ticket.html?res=${encodeURIComponent(resId)}`;
    },

    // QR code généré sur l'appareil : aucun numéro de billet n'est envoyé à un service tiers
    drawQr: function(ctx, text, x, y, size) {
        const qr = qrcode(0, 'M');
        qr.addData(text);
        qr.make();
        const count = qr.getModuleCount();
        const cell = Math.floor(size / (count + 4));
        const offset = Math.floor((size - cell * count) / 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, size, size);
        ctx.fillStyle = '#000000';
        for (let row = 0; row < count; row++) {
            for (let col = 0; col < count; col++) {
                if (qr.isDark(row, col)) ctx.fillRect(x + offset + col * cell, y + offset + row * cell, cell, cell);
            }
        }
    },

    showTicketModal: function(resId) {
        const r = this.state.reservations.find(x => x.id === resId);
        if (!r) {
            this.showToast("Réservation introuvable.", "error");
            return;
        }
        const v = this.ticketView(r);
        const set = (id, text) => { const el = document.getElementById(id); if (el) el.innerText = text; };
        set('ticket-res-id', v.resId);
        set('ticket-lastname', v.lastname.toUpperCase());
        set('ticket-firstname', v.firstname);
        set('ticket-phone', v.phone);
        set('ticket-route', v.route);
        set('ticket-type', v.ticketType);
        set('ticket-departure-date', v.depDate);
        set('ticket-departure-time', v.depTime);
        document.getElementById('ticket-return-section').classList.toggle('hidden', !v.retDate);
        set('ticket-return-date', v.retDate);
        set('ticket-return-time', v.retTime);
        set('ticket-seat', v.seat);
        set('ticket-vehicle', v.vehicle);
        set('ticket-amount-title', v.amountTitle);
        set('ticket-amount', v.amount);
        set('ticket-tx-id', v.txId);
        set('ticket-payment-date', v.payDate);
        set('ticket-payment-provider', v.provider);
        set('ticket-payment-status', `Statut : ${v.status}`);
        document.getElementById('ticket-payment-status').style.color = v.color;
        const badge = document.getElementById('ticket-badge');
        if (badge) {
            badge.innerText = v.badge;
            Object.assign(badge.style, { color: v.color, background: v.background, borderColor: v.color });
        }

        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 360;
        this.drawQr(canvas.getContext('2d'), this.ticketUrl(r.id), 0, 0, 360);
        document.getElementById('ticket-qr').src = canvas.toDataURL('image/png');

        this.state.currentTicketId = r.id;
        set('ticket-email-status', 'Email du passager :');
        const own = this.state.currentUser && r.userId === this.state.currentUser.authId;
        const owner = own ? this.state.currentUser : this.state.users.find(u => u.authId && u.authId === r.userId);
        set('ticket-email-target', owner && owner.email ? owner.email : 'non renseigné');
        document.getElementById('modal-ticket').classList.remove('hidden');
    },

    closeTicketModal: function() {
        document.getElementById('modal-ticket').classList.add('hidden');
    },

    downloadTicketPdf: async function() {
        const r = this.state.reservations.find(x => x.id === this.state.currentTicketId);
        if (!r) return;
        this.showToast("Génération de votre billet (PDF) en cours...", "info");
        try {
            const blob = await this.createPdfBlobFromCanvas(await this.renderTicketCanvas(r));
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `Billet_VIP_Connect_${r.id.replace(/[^a-zA-Z0-9_-]/g, '')}.pdf`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 15000);
        } catch (err) {
            console.error('[Billet PDF]', err);
            this.showToast("Le PDF n'a pas pu être généré. Faites une capture d'écran du billet.", "error");
        }
    },

    getTicketPdfBase64: async function(r) {
        const blob = await this.createPdfBlobFromCanvas(await this.renderTicketCanvas(r));
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    },

    // Le serveur relit la réservation et l'adresse du titulaire : on n'envoie que la référence et le PDF
    sendTicketPdfByEmail: async function(r, quiet = false) {
        let pdfBase64 = null;
        try { pdfBase64 = await this.getTicketPdfBase64(r); } catch (err) { console.warn('[Billet PDF]', err); }
        const result = await this.api('notifications/send-ticket-email', { resId: r.id, pdfBase64 });
        const status = document.getElementById('ticket-email-status');
        if (status && this.state.currentTicketId === r.id) status.innerText = result.success ? 'Envoyé par email à :' : 'Email non envoyé à :';
        if (!result.success) this.showToast(`Billet ${r.id} non envoyé par email : ${result.error}`, "warning");
        else if (!quiet) this.showToast(`Billet envoyé à ${result.emailSentTo}.`, "success");
    },

    resendTicketEmail: async function(resId = this.state.currentTicketId) {
        const r = this.state.reservations.find(x => x.id === resId);
        if (!r) return;
        this.showToast("Envoi du billet en cours...", "info");
        await this.sendTicketPdfByEmail(r);
    },

    renderTicketCanvas: async function(r) {
        const v = this.ticketView(r);

        const W = 1240;
        const H = 1754; // Format A4 en haute définition
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');

        const roundRect = (x, y, w, h, r, fill, stroke, lineW = 2) => {
            ctx.beginPath();
            ctx.moveTo(x + r, y);
            ctx.arcTo(x + w, y, x + w, y + h, r);
            ctx.arcTo(x + w, y + h, x, y + h, r);
            ctx.arcTo(x, y + h, x, y, r);
            ctx.arcTo(x, y, x + w, y, r);
            ctx.closePath();
            if (fill) { ctx.fillStyle = fill; ctx.fill(); }
            if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineW; ctx.stroke(); }
        };

        // Fond de page A4 blanc
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, W, H);

        // Bordure extérieure dorée élégante
        roundRect(50, 50, W - 100, H - 100, 24, '#ffffff', '#c5a880', 4);

        const X = 100;
        const CW = W - 200;
        let Y = 115;

        // EN-TÊTE VIP CONNECT
        ctx.fillStyle = '#9e7d47';
        ctx.font = 'bold 44px Arial, sans-serif';
        ctx.fillText('★', X, Y + 36);

        ctx.fillStyle = '#111118';
        ctx.font = '900 44px Arial, sans-serif';
        ctx.fillText('VIP CONNECT', X + 52, Y + 36);

        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 18px Arial, sans-serif';
        ctx.fillText('TRANSPORT PRIVÉ PREMIUM DOUALA ↔ YAOUNDÉ', X, Y + 72);

        roundRect(X, Y + 88, 430, 36, 8, '#f5efe6', '#d4bd9a', 1.5);
        ctx.fillStyle = '#8e7148';
        ctx.font = 'bold 16px Arial, sans-serif';
        ctx.fillText('SERVICE PREMIÈRE CLASSE • FLOTTE CHANGAN', X + 14, Y + 112);

        // État du règlement, à droite
        roundRect(X + CW - 350, Y, 350, 44, 10, v.background, v.color, 2);
        ctx.fillStyle = v.color;
        ctx.font = 'bold 18px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(v.badge, X + CW - 175, Y + 28, 330);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#64748b';
        ctx.font = '600 18px Arial, sans-serif';
        ctx.fillText('Réf. Réservation', X + CW, Y + 76);

        ctx.fillStyle = '#111118';
        ctx.font = '900 34px Consolas, monospace';
        ctx.fillText(v.resId, X + CW, Y + 116, 480);
        ctx.textAlign = 'left';

        // Ligne dorée sous l'en-tête
        Y += 150;
        ctx.strokeStyle = '#c5a880';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(X, Y);
        ctx.lineTo(X + CW, Y);
        ctx.stroke();

        // SECTION 1 : IDENTIFICATION DU VOYAGEUR
        Y += 35;
        roundRect(X, Y, CW, 175, 16, '#faf8f5', '#d4bd9a', 2);
        ctx.fillStyle = '#9e7d47';
        ctx.font = 'bold 18px Arial, sans-serif';
        ctx.fillText('1. IDENTIFICATION DU VOYAGEUR', X + 28, Y + 40);

        const col1 = X + 28;
        const col2 = X + 360;
        const col3 = X + 690;

        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 16px Arial, sans-serif';
        ctx.fillText('NOM', col1, Y + 85);
        ctx.fillText('PRÉNOM', col2, Y + 85);
        ctx.fillText('TÉLÉPHONE (CONTACT)', col3, Y + 85);

        ctx.fillStyle = '#111118';
        ctx.font = 'bold 28px Arial, sans-serif';
        ctx.fillText(v.lastname.toUpperCase(), col1, Y + 128, 315);
        ctx.fillText(v.firstname || '-', col2, Y + 128, 315);
        ctx.font = 'bold 26px Consolas, monospace';
        ctx.fillText(v.phone, col3, Y + 128, 315);

        // SECTION 2 : DÉTAILS DU VOYAGE & ITINÉRAIRE
        Y += 210;
        roundRect(X, Y, CW, 420, 16, '#ffffff', '#cbd5e0', 2);
        // Bandeau gauche doré
        roundRect(X, Y, 10, 420, 4, '#c5a880', null, 0);

        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 16px Arial, sans-serif';
        ctx.fillText('ITINÉRAIRE EXPRESS', X + 32, Y + 44);

        ctx.fillStyle = '#111118';
        ctx.font = '900 34px Arial, sans-serif';
        ctx.fillText(v.route, X + 32, Y + 86);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 16px Arial, sans-serif';
        ctx.fillText('TYPE DE BILLET', X + CW - 28, Y + 42);
        ctx.textAlign = 'left';

        roundRect(X + CW - 228, Y + 54, 200, 42, 10, '#111118', null, 0);
        ctx.fillStyle = '#c5a880';
        ctx.font = 'bold 20px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(v.ticketType, X + CW - 128, Y + 82);
        ctx.textAlign = 'left';

        // Séparateur
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(X + 28, Y + 116);
        ctx.lineTo(X + CW - 28, Y + 116);
        ctx.stroke();

        // Dates Aller / Retour
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 16px Arial, sans-serif';
        ctx.fillText('DÉPART', X + 32, Y + 154);

        ctx.fillStyle = '#111118';
        ctx.font = 'bold 28px Arial, sans-serif';
        ctx.fillText(`${v.depDate}  à  `, X + 32, Y + 194);
        const depW = ctx.measureText(`${v.depDate}  à  `).width;
        ctx.fillStyle = '#9e7d47';
        ctx.fillText(v.depTime, X + 32 + depW, Y + 194);

        if (v.retDate) {
            ctx.fillStyle = '#64748b';
            ctx.font = 'bold 16px Arial, sans-serif';
            ctx.fillText('TRAJET RETOUR', X + 540, Y + 154);

            ctx.fillStyle = '#111118';
            ctx.font = 'bold 28px Arial, sans-serif';
            ctx.fillText(`${v.retDate}  à  `, X + 540, Y + 194);
            const retW = ctx.measureText(`${v.retDate}  à  `).width;
            ctx.fillStyle = '#9e7d47';
            ctx.fillText(v.retTime, X + 540 + retW, Y + 194);
        }

        // Séparateur pointillé
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = '#cbd5e0';
        ctx.beginPath();
        ctx.moveTo(X + 28, Y + 224);
        ctx.lineTo(X + CW - 28, Y + 224);
        ctx.stroke();
        ctx.setLineDash([]);

        // Place & Véhicule
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 16px Arial, sans-serif';
        ctx.fillText('PLACE RÉSERVÉE', X + 32, Y + 262);
        ctx.fillText('VÉHICULE ASSIGNÉ', X + 540, Y + 262);

        ctx.fillStyle = '#111118';
        ctx.font = '900 28px Arial, sans-serif';
        ctx.fillText(v.seat, X + 32, Y + 302);
        ctx.fillText(v.vehicle + ' (Changan)', X + 540, Y + 302);

        // Points d'embarquement & Franchise Bagages
        roundRect(X + 28, Y + 324, CW - 56, 84, 10, '#faf8f5', '#e2e8f0', 1.5);
        ctx.fillStyle = '#1e293b';
        ctx.font = 'bold 17px Arial, sans-serif';
        ctx.fillText('📍 Agences : Douala (Bonamoussadi / KEVAS SARL)  •  Yaoundé (Etoa-Meki / SOA TOUR)', X + 44, Y + 356);
        ctx.fillStyle = '#9e7d47';
        ctx.font = 'bold 17px Arial, sans-serif';
        ctx.fillText('🧳 Franchise Bagages incluse : 23 kg (malle arrière) + 7 kg (bagage à main)', X + 44, Y + 388);

        // SECTION 3 : DONNÉES FINANCIÈRES & PAIEMENT
        Y += 455;
        roundRect(X, Y, CW, 215, 16, '#faf8f5', '#d4bd9a', 2);
        ctx.fillStyle = '#9e7d47';
        ctx.font = 'bold 18px Arial, sans-serif';
        ctx.fillText('2. RÈGLEMENT', X + 28, Y + 40);

        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 16px Arial, sans-serif';
        ctx.fillText(v.amountTitle.toUpperCase(), col1, Y + 85);
        ctx.fillText('RÉFÉRENCE DU RÈGLEMENT', col2, Y + 85);
        ctx.fillText('DATE DU RÈGLEMENT', col3, Y + 85);

        ctx.fillStyle = '#9e7d47';
        ctx.font = '900 34px Arial, sans-serif';
        ctx.fillText(v.amount, col1, Y + 130, 315);

        ctx.fillStyle = '#111118';
        ctx.font = 'bold 25px Consolas, monospace';
        ctx.fillText(v.txId, col2, Y + 128, 315);

        ctx.font = 'bold 22px Arial, sans-serif';
        ctx.fillText(v.payDate, col3, Y + 128, 315);

        ctx.fillStyle = '#475569';
        ctx.font = '600 19px Arial, sans-serif';
        ctx.fillText(`Mode de règlement : ${v.provider}   •   `, col1, Y + 182);
        const provW = ctx.measureText(`Mode de règlement : ${v.provider}   •   `).width;
        ctx.fillStyle = v.color;
        ctx.font = 'bold 19px Arial, sans-serif';
        ctx.fillText(`Statut : ${v.status}`, col1 + provW, Y + 182);

        // SECTION 4 : QR CODE & MENTIONS LÉGALES
        Y += 255;
        ctx.setLineDash([8, 6]);
        ctx.strokeStyle = '#cbd5e0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(X, Y);
        ctx.lineTo(X + CW, Y);
        ctx.stroke();
        ctx.setLineDash([]);

        Y += 35;
        ctx.fillStyle = '#111118';
        ctx.font = 'bold 22px Arial, sans-serif';
        ctx.fillText(v.paid ? '★ Billet Officiel VIP Connect (Document d\'Embarquement Valide)' : '★ Réservation VIP Connect (embarquement après règlement)', X, Y + 30);

        ctx.fillStyle = '#475569';
        ctx.font = '400 18px Arial, sans-serif';
        ctx.fillText('Présentez ce billet (format numérique sur téléphone ou imprimé) à l\'agence', X, Y + 68);
        ctx.fillText('d\'embarquement 15 minutes avant l\'heure de départ, muni de votre pièce d\'identité.', X, Y + 96);

        ctx.fillStyle = '#9e7d47';
        ctx.font = 'bold 20px Arial, sans-serif';
        ctx.fillText('Assistance & Conciergerie VIP 24h/24 (WhatsApp) : +237 656 70 13 77', X, Y + 138);

        // Encadré QR Code à droite
        const qrBoxSize = 210;
        const qrX = X + CW - qrBoxSize;
        const qrY = Y - 5;
        roundRect(qrX, qrY, qrBoxSize, qrBoxSize + 34, 14, '#ffffff', '#cbd5e0', 2);

        this.drawQr(ctx, this.ticketUrl(v.resId), qrX + 15, qrY + 12, qrBoxSize - 30);

        ctx.fillStyle = '#475569';
        ctx.font = 'bold 15px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('SCAN EMBARQ.', qrX + qrBoxSize / 2, qrY + qrBoxSize + 18);
        ctx.textAlign = 'left';

        return canvas;
    },

    createPdfBlobFromCanvas: async function(canvas) {
        const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
        const base64 = dataUrl.split(',')[1];
        const binStr = atob(base64);
        const jpegBytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) {
            jpegBytes[i] = binStr.charCodeAt(i);
        }

        const imgW = canvas.width;
        const imgH = canvas.height;
        const pageW = 595.28; // A4 largeur en points PDF (72 dpi)
        const pageH = 841.89; // A4 hauteur en points PDF (72 dpi)

        const enc = new TextEncoder();
        const chunks = [];
        const offsets = [0];
        let pos = 0;

        const writeStr = (str) => {
            const b = enc.encode(str);
            chunks.push(b);
            pos += b.length;
        };
        const writeBytes = (b) => {
            chunks.push(b);
            pos += b.length;
        };
        const startObj = (id) => {
            offsets[id] = pos;
            writeStr(`${id} 0 obj\n`);
        };
        const endObj = () => {
            writeStr(`\nendobj\n`);
        };

        // En-tête PDF 1.4
        writeStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

        // 1: Catalog
        startObj(1);
        writeStr('<< /Type /Catalog /Pages 2 0 R >>');
        endObj();

        // 2: Pages
        startObj(2);
        writeStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
        endObj();

        // 3: Page A4
        startObj(3);
        writeStr(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
        endObj();

        // 4: Image XObject (JPEG natif)
        startObj(4);
        writeStr(`<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`);
        writeBytes(jpegBytes);
        writeStr('\nendstream');
        endObj();

        // 5: Content stream (dessine l'image sur toute la page A4)
        const contentStr = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
        const contentBytes = enc.encode(contentStr);
        startObj(5);
        writeStr(`<< /Length ${contentBytes.length} >>\nstream\n`);
        writeBytes(contentBytes);
        writeStr('endstream');
        endObj();

        // Table XREF
        const xrefOffset = pos;
        writeStr('xref\n0 6\n0000000000 65535 f \n');
        for (let i = 1; i <= 5; i++) {
            const off = String(offsets[i]).padStart(10, '0');
            writeStr(`${off} 00000 n \n`);
        }

        // Trailer
        writeStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

        return new Blob(chunks, { type: 'application/pdf' });
    }
});
