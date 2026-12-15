/** Avis des voyageurs */
Object.assign(app, {
    submitReview: async function(event) {
        event.preventDefault();
        if (!this.state.currentUser) {
            this.showModalAlert("Connectez-vous pour publier un avis.", "Connexion Requise", "info");
            this.showSection('login');
            return;
        }
        let result;
        try {
            result = await window.vipSupabase.addReview(
                parseInt(document.getElementById('review-stars').value, 10),
                document.getElementById('review-text').value.trim(),
                document.getElementById('review-role').value.trim());
        } catch (err) {
            result = { error: 'network' };
        }
        if (result.error) {
            this.showModalAlert(this.errorText(result.error), "Avis Non Publié", "warning");
            return;
        }
        event.target.reset();
        document.getElementById('review-stars').value = '5';
        document.querySelectorAll('#star-selector i').forEach(star => { star.className = 'fa-solid fa-star'; });
        this.loadReviews();
        this.showModalAlert("Votre avis est publié. Merci pour votre confiance !", "Avis Enregistré", "success");
    },

    loadReviews: async function() {
        try {
            this.state.reviews = await window.vipSupabase.fetchReviews();
        } catch (err) {
            console.warn('[Avis]', err.message);
        }
        this.renderReviews();
    },

    renderReviews: function() {
        const card = r => {
            const stars = Math.min(5, Math.max(1, Number(r.stars) || 5));
            const initials = (r.author || 'VP').split(' ').filter(Boolean).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('');
            return `
                <div class="testimonial-card">
                    <div class="testimonial-card-top">
                        <div class="stars">
                            ${'<i class="fas fa-star"></i>'.repeat(stars)}${'<i class="far fa-star" style="opacity: 0.35;"></i>'.repeat(5 - stars)}
                            <span class="star-score">${stars.toFixed(1)}</span>
                        </div>
                        ${r.verified ? '<span class="testimonial-verified-pill"><i class="fas fa-circle-check"></i> Voyage effectué</span>' : ''}
                    </div>
                    <div class="testimonial-quote-mark"><i class="fas fa-quote-right"></i></div>
                    <p class="testimonial-text">"${this.esc(r.text)}"</p>
                    <div class="testimonial-author">
                        <div class="author-img">${this.esc(initials)}</div>
                        <div class="author-info">
                            <h4>${this.esc(r.author)}</h4>
                            <p>${[r.role, r.date].filter(Boolean).map(v => this.esc(v)).join(' &bull; ')}</p>
                        </div>
                    </div>
                </div>`;
        };
        const reviews = this.state.reviews; // Plus récents en premier
        const grid = document.getElementById('reviews-grid');
        if (grid) {
            grid.innerHTML = reviews.map(card).join('')
                || '<p style="text-align:center;color:var(--text-muted);">Aucun avis pour le moment. Soyez le premier à partager votre expérience.</p>';
        }
        // Accueil : de vrais avis, ou rien
        const home = document.getElementById('home-reviews');
        if (home) {
            document.getElementById('home-reviews-grid').innerHTML = reviews.slice(0, 3).map(card).join('');
            home.classList.toggle('hidden', reviews.length === 0);
        }
    },

    initStarRatingSelector: function() {
        const starContainer = document.getElementById('star-selector');
        const starsInput = document.getElementById('review-stars');
        if (!starContainer || !starsInput) return;

        const stars = starContainer.querySelectorAll('i');

        const updateStars = (rating) => {
            stars.forEach((star, index) => {
                if (index < rating) {
                    star.className = 'fa-solid fa-star';
                } else {
                    star.className = 'fa-regular fa-star';
                }
            });
        };

        stars.forEach(star => {
            // Click to select
            star.addEventListener('click', () => {
                const value = parseInt(star.getAttribute('data-value'), 10);
                starsInput.value = value;
                updateStars(value);
            });

            // Hover preview
            star.addEventListener('mouseenter', () => {
                const value = parseInt(star.getAttribute('data-value'), 10);
                updateStars(value);
            });
        });

        // Restore selected on mouse leave
        starContainer.addEventListener('mouseleave', () => {
            const currentValue = parseInt(starsInput.value, 10) || 5;
            updateStars(currentValue);
        });

        // Initialize state
        updateStars(parseInt(starsInput.value, 10) || 5);
    }
});
