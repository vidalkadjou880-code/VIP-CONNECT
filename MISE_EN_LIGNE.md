# Mise en ligne de la version « sécurité et fiabilité »

La base et le site changent **ensemble** : l'ancien site ne fonctionne plus après la migration, et le nouveau ne fonctionne pas avant. Choisir un moment sans départ ni réservation en cours.

## 1. Avant

- [ ] **Sauvegarder la base** : Supabase > Database > Backups, ou exporter chaque table en CSV. La migration supprime définitivement les anciens mots de passe et les avis d'exemple.
- [ ] Supabase > Authentication > Email Templates : les modèles « Magic Link » et « Confirm signup » doivent contenir `{{ .Token }}`, le code à 6 chiffres.
- [ ] Supabase > Authentication > URL Configuration : y mettre l'adresse du site.
- [ ] Supabase > Authentication > Providers > Email : laisser « Confirm email » activé.
- [ ] Vercel > Settings > Environment Variables : renseigner les variables de [.env.example](.env.example).

## 2. Publier

- [ ] Exécuter `supabase/migrations/20261215120000_securite_roles_reservations.sql` dans Supabase > SQL Editor.
- [ ] Publier le code aussitôt après.
- [ ] Exécuter `supabase/rappels-cron.sql` après y avoir mis les deux valeurs (rappels de départ).

## 3. Juste après

- [ ] **Administration** : cliquer sur « Mot de passe oublié » avec l'adresse email du compte administrateur et choisir un mot de passe. Un code par email est ensuite demandé à chaque connexion. Tous les autres comptes administrateurs ont perdu ce rôle.
- [ ] Console > Code QR & Alertes SOS : relever le **nouveau code** de contrôle des billets. L'ancien (2846) était public.
- [ ] **Chauffeurs** : chacun doit réactiver son compte (Console > Chauffeurs > bouton « Email »).
- [ ] **Clients** : prévenir qu'un nouveau mot de passe est nécessaire, par « Mot de passe oublié ».
- [ ] **Identités déjà validées** : les contrôler une fois. Avant cette version, n'importe qui pouvait se déclarer validé.
- [ ] **Anciennes réservations** : elles apparaissent « à régler » ou comme anciens tests. Les anciens allers-retours (35 000 FCFA) n'ont pas de date de retour enregistrée : appeler ces clients.
- [ ] Remplacer les clés Brevo et Supabase si l'ancien `server.js` a déjà tourné sur un serveur public : il laissait lire le fichier `.env`.

## 4. Vérifier

- [ ] Créer un compte client, envoyer une pièce d'identité, la valider dans la console.
- [ ] Réserver, recevoir l'email, scanner le QR code avec un téléphone.
- [ ] Marquer la réservation réglée, puis valider l'embarquement.
- [ ] Tester le bouton SOS et la réception de l'alerte.
- [ ] Supabase > Integrations > Cron : la tâche `vip-rappels-depart` s'exécute toutes les 10 minutes sans erreur.

## En cas de problème

Revenir à l'ancien code ne suffit pas : il ne sait pas lire la nouvelle base. Corriger en avant, ou restaurer **la base et le code** d'avant la mise en ligne.
