/** Vérification d'identité côté client */
Object.assign(app, {
    processFile: function(file, type) {
        if (!file.type.startsWith('image/')) {
            this.showToast(this.state.lang === 'fr' ? "Veuillez sélectionner une image (JPG, PNG)." : "Please select a valid image file.", "error");
            return;
        }
        // Réduit les photos de galerie (souvent 5 à 12 Mo) et les convertit en JPEG
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            const ratio = Math.min(1, 1800 / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.width * ratio);
            canvas.height = Math.round(img.height * ratio);
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            URL.revokeObjectURL(url);
            this.applyDocumentImage(type, canvas.toDataURL('image/jpeg', 0.88));
            this.closeCamera(type);
            this.showToast(this.state.lang === 'fr' ? "Photo chargée depuis la galerie." : "Photo loaded from gallery.", "success");
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            this.showToast(this.state.lang === 'fr' ? "Ce format d'image n'est pas lisible. Utilisez une photo JPG ou PNG." : "Unreadable image. Use a JPG or PNG photo.", "error");
        };
        img.src = url;
    },

    handleKYCSubmit: async function(event) {
        event.preventDefault();
        const user = this.state.currentUser;
        if (!user) return;
        const value = id => document.getElementById(id).value.trim();
        const data = {
            firstname: value('kyc-firstname'), lastname: value('kyc-lastname'),
            docNumber: value('kyc-doc-number'), dob: value('kyc-dob')
        };
        if (!data.firstname || !data.lastname || !data.docNumber || !data.dob) {
            this.showModalAlert("Veuillez renseigner tous les champs obligatoires (prénom, nom, numéro de document, date de naissance).", "Formulaire Incomplet", "warning");
            return;
        }
        const checked = document.querySelector('input[name="kyc-doc-type"]:checked');
        data.docType = checked && checked.value === 'passport' ? 'passport' : 'cni';
        const needed = data.docType === 'passport' ? ['recto', 'selfie'] : ['recto', 'verso', 'selfie'];
        const docs = user.tempDocs || {};
        if (needed.some(type => !docs[type])) {
            this.showModalAlert(
                data.docType === 'passport'
                    ? "Vous devez fournir les 2 photos obligatoires (passeport et selfie)."
                    : "Vous devez fournir les 3 photos obligatoires (CNI recto, CNI verso et selfie).",
                "Photos Manquantes", "warning");
            return;
        }

        const btn = document.getElementById('btn-submit-kyc');
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Envoi sécurisé des pièces en cours...';
        try {
            const db = window.vipSupabase;
            for (const type of needed) {
                const blob = await (await fetch(docs[type])).blob();
                data[type] = await db.uploadKycDocument(user.authId, type, blob);
            }
            const result = await db.submitKyc({ verso: null, ...data });
            if (result.error) throw Object.assign(new Error(result.error), { code: result.error });
            user.kyc = result.user.kyc;
            delete user.tempDocs;
            ['recto', 'verso', 'selfie'].forEach(type => this.removeCapturedPhoto(null, type));
            document.getElementById('form-kyc').reset();
            this.renderKYCStatusAlert();
            this.updateHeaderMenu();
            window.scrollTo({ top: 0, behavior: 'smooth' });
            this.showModalAlert("Vos documents d'identité ont été transmis.\n\nNotre équipe examine votre dossier et vous préviendra par email.", "Documents Soumis avec Succès", "success");
        } catch (err) {
            console.warn('[KYC]', err.message);
            this.showModalAlert(`Vos documents n'ont pas été enregistrés. ${this.errorText(err.code)}`, "Envoi Échoué", "error");
        } finally {
            btn.disabled = false;
            btn.innerText = this.t('kyc.submit_btn');
        }
    },

    renderKYCStatusAlert: function() {
        const user = this.state.currentUser;
        const container = document.getElementById('kyc-status-alert');
        const formKyc = document.getElementById('form-kyc');
        const kycHeaderIntro = document.querySelector('#sec-kyc-verification .card-premium > div:first-child');
        if (!container || !user) return;

        if (!user.kyc || user.kyc.status === 'none') {
            if (formKyc) formKyc.classList.remove('hidden');
            if (kycHeaderIntro) kycHeaderIntro.style.display = 'block';
            container.innerHTML = `
                <div class="alert-box alert-warning">
                    ${this.t('kyc.status_none')}
                </div>
            `;
            const submitBtn = document.getElementById('btn-submit-kyc');
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerText = this.t('kyc.submit_btn');
            }
        } else if (user.kyc.status === 'pending') {
            // MASQUER ENTIÈREMENT LE FORMULAIRE DE SOUMISSION (Aucun champ résiduel visible)
            if (formKyc) {
                formKyc.classList.add('hidden');
            }
            if (kycHeaderIntro) {
                kycHeaderIntro.style.display = 'none';
            }

            // Réinitialiser les champs de saisie pour garantir la sécurité et la confidentialité
            const kycFirstnameEl = document.getElementById('kyc-firstname');
            const kycLastnameEl = document.getElementById('kyc-lastname');
            const kycDocNumberEl = document.getElementById('kyc-doc-number');
            const kycDobEl = document.getElementById('kyc-dob');
            if (kycFirstnameEl) kycFirstnameEl.value = '';
            if (kycLastnameEl) kycLastnameEl.value = '';
            if (kycDocNumberEl) kycDocNumberEl.value = '';
            if (kycDobEl) kycDobEl.value = '';

            const rawDate = user.kyc.submittedAt || user.kyc.updated_at || new Date().toISOString();
            let dateStr = 'Récemment';
            try {
                const d = new Date(rawDate);
                dateStr = d.toLocaleDateString(this.state.lang === 'fr' ? 'fr-FR' : 'en-US', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric'
                });
            } catch(e) {}

            const docTypeLabel = user.kyc.docType === 'passport'
                ? (this.state.lang === 'fr' ? 'Passeport Officiel' : 'Official Passport')
                : (this.state.lang === 'fr' ? 'Carte Nationale d\'Identité (CNI)' : 'National ID Card (CNI)');

            container.innerHTML = `
                <div class="kyc-pending-card">
                    <div class="kyc-pending-glow-badge">
                        <i class="fas fa-hourglass-half"></i>
                    </div>
                    <h2 class="kyc-pending-title">${this.state.lang === 'fr' ? 'Dossier en cours de vérification' : 'Verification in Progress'}</h2>
                    <p class="kyc-pending-desc">
                        ${this.state.lang === 'fr'
                            ? "Vos documents d'identité ont bien été enregistrés et sont actuellement examinés par notre équipe administrative. La réservation de navettes sera débloquée dès l'approbation de votre compte."
                            : "Your identity documents have been successfully recorded and are currently being reviewed by our administrative team. Shuttle booking will be unlocked upon account approval."}
                    </p>

                    <div class="kyc-status-summary-box">
                        <div class="kyc-summary-row">
                            <span class="kyc-summary-label">${this.state.lang === 'fr' ? 'Statut du compte' : 'Account Status'}</span>
                            <span class="badge badge-pending"><i class="fas fa-clock"></i> ${this.state.lang === 'fr' ? 'Examen en cours' : 'Under Review'}</span>
                        </div>
                        <div class="kyc-summary-row">
                            <span class="kyc-summary-label">${this.state.lang === 'fr' ? 'Pièce enregistrée' : 'Submitted Document'}</span>
                            <span class="kyc-summary-val">${docTypeLabel}</span>
                        </div>
                        <div class="kyc-summary-row">
                            <span class="kyc-summary-label">${this.state.lang === 'fr' ? 'Date de transmission' : 'Submission Date'}</span>
                            <span class="kyc-summary-val">${dateStr}</span>
                        </div>
                        <div class="kyc-summary-row no-border">
                            <span class="kyc-summary-label">${this.state.lang === 'fr' ? 'Notification' : 'Notification'}</span>
                            <span class="kyc-summary-val" style="color: var(--primary-gold);"><i class="fas fa-bell"></i> ${this.state.lang === 'fr' ? 'Par email dès validation' : 'By email upon approval'}</span>
                        </div>
                    </div>

                    <div class="kyc-pending-actions">
                        <button type="button" class="btn-gold" style="width: auto; padding: 12px 24px;" onclick="app.showSection('dashboard')">
                            <i class="fas fa-home" style="margin-right: 8px;"></i> ${this.state.lang === 'fr' ? 'Retour au Tableau de Bord' : 'Go to Dashboard'}
                        </button>
                        <button type="button" class="btn-outline" style="width: auto; padding: 12px 20px;" onclick="app.syncWithSupabase(true)">
                            <i class="fas fa-sync-alt" style="margin-right: 8px;"></i> ${this.state.lang === 'fr' ? 'Actualiser mon statut' : 'Refresh Status'}
                        </button>
                    </div>
                </div>
            `;
        } else if (user.kyc.status === 'rejected') {
            if (formKyc) formKyc.classList.remove('hidden');
            if (kycHeaderIntro) kycHeaderIntro.style.display = 'block';
            container.innerHTML = `
                <div class="alert-box alert-warning" style="background: rgba(255, 77, 77, 0.15); border: 1px solid rgba(255, 77, 77, 0.4); color: #ff6b6b; padding: 18px 20px; border-radius: 12px; margin-bottom: 25px;">
                    <div style="font-size: 16px; font-weight: 700; margin-bottom: 6px;">
                        <i class="fas fa-times-circle" style="margin-right: 8px;"></i> ${this.t('kyc.status_rejected', { motif: this.esc(user.kyc.comments || "Documents flous ou non conformes") })}
                    </div>
                    <p style="font-size: 13px; margin: 0; color: #f0f0f0;">
                        ${this.state.lang === 'fr'
                            ? "Veuillez reprendre les photos de votre pièce d'identité ou selfie de façon nette et soumettre à nouveau le formulaire ci-dessous."
                            : "Please retake clear photos of your ID document or selfie and resubmit the form below."}
                    </p>
                </div>
            `;
            const submitBtn = document.getElementById('btn-submit-kyc');
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerText = this.t('kyc.submit_btn');
            }
        } else if (user.kyc.status === 'approved') {
            if (formKyc) formKyc.classList.add('hidden');
            if (kycHeaderIntro) kycHeaderIntro.style.display = 'none';
            container.innerHTML = `
                <div class="kyc-approved-card">
                    <div class="kyc-approved-glow-badge">
                        <i class="fas fa-check-circle"></i>
                    </div>
                    <h2 class="kyc-approved-title">${this.state.lang === 'fr' ? 'Identité Validée & Compte VIP Actif' : 'Identity Verified & VIP Account Active'}</h2>
                    <p class="kyc-approved-desc">
                        ${this.state.lang === 'fr'
                            ? `Félicitations <strong>${this.esc(user.firstname)}</strong> ! Vos documents d'identité ont été vérifiés et certifiés avec succès. Vous avez désormais un accès illimité à l'ensemble de nos navettes Première Classe VIP Connect.`
                            : `Congratulations <strong>${this.esc(user.firstname)}</strong>! Your identity documents have been successfully verified and approved. You now have full access to all VIP Connect First Class shuttles.`}
                    </p>
                    <div style="margin-top: 25px;">
                        <button type="button" class="btn-gold" style="width: auto; padding: 12px 28px;" onclick="app.showSection('dashboard')">
                            <i class="fas fa-car" style="margin-right: 8px;"></i> ${this.state.lang === 'fr' ? 'Réserver une navette maintenant' : 'Book a Shuttle Now'}
                        </button>
                    </div>
                </div>
            `;
        }
    },

    handleDocTypeChange: function() {
        const docTypeEl = document.querySelector('input[name="kyc-doc-type"]:checked');
        const docType = docTypeEl ? docTypeEl.value : 'cni';
        const versoGroup = document.getElementById('verso-upload-group');
        if (versoGroup) {
            if (docType === 'passport') {
                versoGroup.classList.add('hidden');
            } else {
                versoGroup.classList.remove('hidden');
            }
        }
    },

    setupDragAndDrop: function() {
        const fileTypes = ['recto', 'verso'];

        fileTypes.forEach(type => {
            const dropzone = document.getElementById(`drop-${type}`);
            if (!dropzone) return;

            // Empêcher le comportement par défaut (ouvrir le fichier dans le navigateur)
            ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
                dropzone.addEventListener(eventName, (e) => e.preventDefault(), false);
                dropzone.addEventListener(eventName, (e) => e.stopPropagation(), false);
            });

            // Gérer les effets visuels de survol
            ['dragenter', 'dragover'].forEach(eventName => {
                dropzone.addEventListener(eventName, () => {
                    dropzone.classList.add('dragover');
                }, false);
            });

            ['dragleave', 'drop'].forEach(eventName => {
                dropzone.addEventListener(eventName, () => {
                    dropzone.classList.remove('dragover');
                }, false);
            });

            // Gérer le drop du fichier
            dropzone.addEventListener('drop', (e) => {
                const dt = e.dataTransfer;
                const files = dt.files;

                if (files.length > 0) {
                    const fileInput = document.getElementById(`file-${type}`);
                    if (fileInput) {
                        fileInput.files = files;
                        this.processFile(files[0], type);
                    }
                }
            }, false);
        });
    },

    stateCameraStreams: {},

    stateCameraFacing: {},

    openCamera: async function(type, event) {
        if (event) event.stopPropagation();

        // Si une autre caméra est déjà active, la refermer
        ['recto', 'verso', 'selfie'].forEach(t => {
            if (t !== type) this.closeCamera(t);
        });

        const idleEl = document.getElementById(`idle-${type}`);
        const cameraBoxEl = document.getElementById(`camera-box-${type}`);
        const previewEl = document.getElementById(`preview-${type}-container`);
        const video = document.getElementById(`camera-video-${type}`);
        const dropEl = document.getElementById(`drop-${type}`);

        if (!cameraBoxEl || !video) return;

        // Défilement automatique centré pour une vue parfaite sur smartphone
        if (dropEl) {
            dropEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }

        // Vérification de la compatibilité du navigateur
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            this.showToast(this.state.lang === 'fr'
                ? "Caméra non supportée directement. Utilisez l'option galerie ci-dessous."
                : "Camera not directly supported. Use the gallery option below.", "warning");
            if (idleEl) idleEl.classList.add('hidden');
            cameraBoxEl.classList.remove('hidden');
            return;
        }

        // Déterminer la caméra : user (frontale) pour selfie, environment (arrière) pour documents
        const defaultFacing = type === 'selfie' ? 'user' : 'environment';
        const facingMode = this.stateCameraFacing[type] || defaultFacing;
        this.stateCameraFacing[type] = facingMode;

        try {
            const constraints = {
                video: {
                    facingMode: { ideal: facingMode },
                    width: { ideal: 1280 },
                    height: { ideal: 720 }
                },
                audio: false
            };

            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            video.srcObject = stream;
            this.stateCameraStreams[type] = stream;

            if (idleEl) idleEl.classList.add('hidden');
            if (previewEl) previewEl.classList.add('hidden');
            cameraBoxEl.classList.remove('hidden');

            try {
                await video.play();
            } catch (playErr) {
                console.warn("Lecture vidéo auto démarrée:", playErr);
            }
        } catch (err) {
            console.error("Erreur d'accès à la caméra:", err);
            this.showToast(this.state.lang === 'fr'
                ? "Accès caméra refusé ou indisponible. Vous pouvez choisir une photo de votre galerie."
                : "Camera access unavailable. You can choose a photo from your gallery.", "warning");

            if (idleEl) idleEl.classList.add('hidden');
            cameraBoxEl.classList.remove('hidden');
            const fileInput = document.getElementById(`file-${type}`);
            if (fileInput) {
                fileInput.click();
            }
        }
    },

    closeCamera: function(type, event) {
        if (event) event.stopPropagation();

        if (this.stateCameraStreams && this.stateCameraStreams[type]) {
            this.stateCameraStreams[type].getTracks().forEach(track => track.stop());
            delete this.stateCameraStreams[type];
        }

        const video = document.getElementById(`camera-video-${type}`);
        if (video) video.srcObject = null;

        const cameraBoxEl = document.getElementById(`camera-box-${type}`);
        if (cameraBoxEl) cameraBoxEl.classList.add('hidden');

        const idleEl = document.getElementById(`idle-${type}`);
        const previewEl = document.getElementById(`preview-${type}-container`);

        const hasPhoto = this.state.currentUser && this.state.currentUser.tempDocs && this.state.currentUser.tempDocs[type];
        if (hasPhoto) {
            if (previewEl) previewEl.classList.remove('hidden');
            if (idleEl) idleEl.classList.add('hidden');
        } else {
            if (idleEl) idleEl.classList.remove('hidden');
            if (previewEl) previewEl.classList.add('hidden');
        }
    },

    switchCameraFacing: async function(type, event) {
        if (event) event.stopPropagation();
        const current = this.stateCameraFacing[type] || (type === 'selfie' ? 'user' : 'environment');
        this.stateCameraFacing[type] = current === 'user' ? 'environment' : 'user';

        // Stopper le flux en cours
        if (this.stateCameraStreams && this.stateCameraStreams[type]) {
            this.stateCameraStreams[type].getTracks().forEach(t => t.stop());
            delete this.stateCameraStreams[type];
        }

        await this.openCamera(type, event);
    },

    capturePhoto: function(type, event) {
        if (event) event.stopPropagation();

        const video = document.getElementById(`camera-video-${type}`);
        const canvas = document.getElementById('camera-canvas') || document.createElement('canvas');

        if (!video) return;

        const width = video.videoWidth || 640;
        const height = video.videoHeight || 480;

        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext('2d');
        // Si selfie, effet miroir horizontal pour un rendu naturel
        const facing = this.stateCameraFacing[type] || (type === 'selfie' ? 'user' : 'environment');
        if (facing === 'user') {
            context.translate(width, 0);
            context.scale(-1, 1);
        }
        context.drawImage(video, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);

        this.applyDocumentImage(type, dataUrl);
        this.closeCamera(type);
        this.showToast(this.state.lang === 'fr' ? "Photo enregistrée avec succès !" : "Photo captured successfully!", "success");
    },

    handleFileSelect: function(event, type) {
        const file = event.target.files && event.target.files[0];
        if (!file) return;
        this.processFile(file, type);
    },

    applyDocumentImage: function(type, dataUrl) {
        if (!this.state.currentUser) return;
        if (!this.state.currentUser.tempDocs) {
            this.state.currentUser.tempDocs = {};
        }
        this.state.currentUser.tempDocs[type] = dataUrl;

        const previewContainer = document.getElementById(`preview-${type}-container`);
        const idleEl = document.getElementById(`idle-${type}`);

        if (previewContainer) {
            previewContainer.innerHTML = `
                <img src="${dataUrl}" class="upload-preview" alt="Document ${type}">
                <div class="preview-badge-success"><i class="fas fa-check-circle"></i> ${this.state.lang === 'fr' ? 'Photo enregistrée' : 'Photo saved'}</div>
                <button class="upload-remove" type="button" onclick="app.removeCapturedPhoto(event, '${type}')" title="Supprimer ou reprendre">
                    <i class="fas fa-times"></i>
                </button>
            `;
            previewContainer.classList.remove('hidden');
        }
        if (idleEl) idleEl.classList.add('hidden');
    },

    removeCapturedPhoto: function(event, type) {
        if (event) event.stopPropagation();

        if (this.state.currentUser && this.state.currentUser.tempDocs) {
            delete this.state.currentUser.tempDocs[type];
        }

        const previewContainer = document.getElementById(`preview-${type}-container`);
        if (previewContainer) {
            previewContainer.classList.add('hidden');
            previewContainer.innerHTML = '';
        }

        const idleEl = document.getElementById(`idle-${type}`);
        if (idleEl) {
            idleEl.classList.remove('hidden');
        }

        const cameraBoxEl = document.getElementById(`camera-box-${type}`);
        if (cameraBoxEl) {
            cameraBoxEl.classList.add('hidden');
        }
    }
});
