# VIP Connect

Réservation de navettes **Douala ↔ Yaoundé** : 3 places par véhicule, identité vérifiée, billet PDF avec QR code, suivi GPS, espace chauffeur et console d'administration.

Pour publier une nouvelle version, suivre [MISE_EN_LIGNE.md](MISE_EN_LIGNE.md).

## Organisation

| Emplacement | Rôle |
|---|---|
| `index.html`, `style.css`, `locales/` | Page unique, styles, textes français et anglais |
| `js/` | Logique de l'application, un fichier par domaine (`booking.js`, `ticket.js`, `admin.js`…) |
| `js/vendor/` | Bibliothèques : Supabase 2.120.1, Leaflet 1.9.4, qrcode-generator 1.4.4 |
| `supabase-client.js` | Seul point d'accès aux données |
| `verify-ticket.html` | Contrôle d'un billet après lecture du QR code |
| `api/` | Fonctions serveur Vercel : connexion par téléphone, emails, rappels |
| `supabase/migrations/` | Structure de la base et **règles d'accès** |
| `server.js` | Serveur de développement local uniquement |

## Règles à respecter

- **La sécurité est dans la base.** Prix, places, rôles et droits sont décidés par les migrations. Cacher un bouton ne protège rien.
- Toute valeur affichée dans du HTML passe par `this.esc()`, et par `this.jsArg()` dans un attribut `onclick`.
- Un message de succès ne s'affiche que si l'opération a réellement réussi.
- Les heures sont celles du Cameroun (UTC+1) : utiliser `this.today()` et `this.departureDate()`.

## Développement

```bash
node server.js            # http://localhost:3000, utilise le fichier .env
cd tests
npm install               # la première fois
npm test                  # Edge ou Chrome nécessaire
```

`node server.js` se connecte à la base indiquée dans `.env`. Les tests, eux, créent une base PostgreSQL temporaire : ni Supabase ni Brevo ne sont contactés.

## Brancher le paiement en ligne

Aujourd'hui une réservation est enregistrée « à régler », puis l'administration clique sur « Marquer réglé ». Avec un agrégateur :

1. Créer `api/payments/initiate.js` : il lit le montant **en base** et démarre la transaction.
2. Créer `api/payments/webhook.js` : il vérifie la signature de l'agrégateur, le montant et la devise, puis appelle la fonction `vip_mark_paid(réservation, opérateur, référence)` avec la clé `service_role`. Une référence déjà utilisée est refusée.
3. Dans `js/booking.js`, lancer le paiement à la fin de `confirmBooking`.

Le navigateur ne doit jamais déclarer lui-même qu'un paiement a réussi.
