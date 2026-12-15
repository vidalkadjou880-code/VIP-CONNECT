// Gabarits des emails. Toutes les valeurs reçues sont échappées par « safe ».
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = v => (typeof v === 'string' ? v.replace(/[&<>"']/g, c => ESC[c]) : v);
const safe = build => data => build(Object.fromEntries(Object.entries(data).map(([k, v]) => [k, esc(v)])));

const SEATS = { front: 'Avant (Place 1)', back_left: 'Arrière Gauche (Place 2)', back_right: 'Arrière Droite (Place 3)' };
const seatLabel = id => SEATS[id] || id || 'Confirmé';

function buildTicketEmailHtml(data) {
  const paid = data.paymentStatus === 'paye';
  const color = paid ? '#34c759' : '#f59e0b';
  return `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <title>Votre Billet VIP Connect</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0b0c10; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f0f0f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #0b0c10; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 640px; background-color: #12141c; border-radius: 16px; border: 1px solid #c5a880; overflow: hidden; box-shadow: 0 10px 40px rgba(0,0,0,0.7);">
          <tr>
            <td style="background: linear-gradient(135deg, #181a24 0%, #202434 100%); padding: 28px 30px; border-bottom: 2px solid #c5a880;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size: 24px; font-weight: 800; color: #c5a880; letter-spacing: 2px;">★ VIP CONNECT</div>
                    <div style="font-size: 11px; color: #a0aec0; text-transform: uppercase; letter-spacing: 1.5px; margin-top: 4px;">Service Première Classe • Douala ↔ Yaoundé</div>
                  </td>
                  <td align="right">
                    <span style="display: inline-block; border: 1px solid ${color}; color: ${color}; font-size: 11px; font-weight: bold; padding: 4px 10px; border-radius: 6px; text-transform: uppercase;">
                      ${paid ? '✓ Billet confirmé et réglé' : 'Place réservée, à régler'}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 25px 30px 10px 30px;">
              <h1 style="color: #ffffff; font-size: 20px; margin: 0 0 10px 0;">Bonjour ${data.passengerName || 'Cher Client VIP'},</h1>
              <p style="color: #cbd5e0; font-size: 14px; line-height: 1.6; margin: 0;">
                Votre réservation pour le trajet <strong>${data.route}</strong> est enregistrée. ${data.hasPdf ? 'Votre <strong>billet PDF avec son QR code</strong> est joint à cet email.' : 'Retrouvez votre billet et son QR code dans votre espace client.'}${paid ? '' : '<br><strong>Votre place doit être réglée avant l\'embarquement.</strong>'}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 15px 30px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #191c28; border: 1px solid rgba(197, 168, 128, 0.3); border-radius: 12px; padding: 20px;">
                <tr>
                  <td colspan="2" style="padding-bottom: 15px; border-bottom: 1px solid rgba(255,255,255,0.08);">
                    <div style="font-size: 11px; text-transform: uppercase; color: #c5a880; letter-spacing: 1px; font-weight: bold;">Référence Billet</div>
                    <div style="font-size: 20px; font-weight: 800; color: #ffffff; font-family: monospace;">${data.resId || 'RES-00000'}</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 12px 0; border-bottom: 1px dashed rgba(255,255,255,0.08);">
                    <span style="font-size: 11px; color: #a0aec0; display: block;">Itinéraire :</span>
                    <strong style="font-size: 15px; color: #ffffff;">${data.route}</strong>
                  </td>
                  <td style="padding: 12px 0; border-bottom: 1px dashed rgba(255,255,255,0.08); text-align: right;">
                    <span style="font-size: 11px; color: #a0aec0; display: block;">Type :</span>
                    <strong style="font-size: 14px; color: #c5a880;">${data.typeLabel}</strong>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 12px 0; border-bottom: 1px dashed rgba(255,255,255,0.08);">
                    <span style="font-size: 11px; color: #a0aec0; display: block;">Date de départ :</span>
                    <strong style="font-size: 15px; color: #ffffff;">${data.date}</strong>
                  </td>
                  <td style="padding: 12px 0; border-bottom: 1px dashed rgba(255,255,255,0.08); text-align: right;">
                    <span style="font-size: 11px; color: #a0aec0; display: block;">Heure précise :</span>
                    <strong style="font-size: 18px; color: #c5a880;">${data.time}</strong>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 12px 0; border-bottom: 1px dashed rgba(255,255,255,0.08);">
                    <span style="font-size: 11px; color: #a0aec0; display: block;">Siège attribué :</span>
                    <strong style="font-size: 14px; color: #ffffff;">${data.seatLabel}</strong>
                  </td>
                  <td style="padding: 12px 0; border-bottom: 1px dashed rgba(255,255,255,0.08); text-align: right;">
                    <span style="font-size: 11px; color: #a0aec0; display: block;">Véhicule VIP :</span>
                    <strong style="font-size: 14px; color: #ffffff;">Changan Privée #${data.vehicleId || 1}</strong>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 12px 0;">
                    <span style="font-size: 11px; color: #a0aec0; display: block;">${paid ? 'Montant réglé' : 'Montant à régler'} :</span>
                    <strong style="font-size: 18px; color: ${color};">${data.amountLabel}</strong>
                  </td>
                  <td style="padding: 12px 0; text-align: right;">
                    <span style="font-size: 11px; color: #a0aec0; display: block;">Transaction :</span>
                    <span style="font-size: 12px; font-family: monospace; color: #c5a880;">${data.txId || '-'}</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 15px 30px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #ffffff; border-radius: 12px; padding: 20px; color: #111118;">
                <tr>
                  <td style="vertical-align: middle;">
                    <div style="font-size: 13px; font-weight: bold; color: #111118; margin-bottom: 5px;">
                      📍 Points de Rendez-vous & Embarquement
                    </div>
                    <p style="font-size: 11px; color: #4a5568; line-height: 1.5; margin: 0 0 8px 0;">
                      <strong>Douala :</strong> Bonamoussadi (KEVAS SARL).<br>
                      <strong>Yaoundé :</strong> Etoa-Meki (SOA TOUR).<br>
                      <strong>Bagages inclus :</strong> 23 kg (malle arrière) + 7 kg (bagage à main).
                    </p>
                    <div style="font-size: 11px; color: #e53e3e; font-weight: bold;">
                      ⏱ Présentation requise 15 minutes avant l'heure de départ.
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color: #10121a; padding: 20px 30px; text-align: center; border-top: 1px solid rgba(255,255,255,0.08); font-size: 11px; color: #718096;">
              <p style="margin: 0 0 5px 0;">Assistance Voyageur 24h/24 (WhatsApp) : <strong>+237 656 70 13 77</strong> | vidalkadjou880@gmail.com</p>
              <p style="margin: 0;">© 2026 VIP Connect Transport Agency. Tous droits réservés.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}

function buildKycStatusEmailHtml(data) {
  const isApproved = data.status === 'approved';
  const passengerName = data.passengerName || 'Voyageur VIP';
  const motif = data.motif || 'Documents d\'identité jugés illisibles, non conformes ou incomplets.';
  const appUrl = (process.env.APP_URL || 'https://vip-connect.vercel.app').replace(/\/$/, '');

  const accentColor = isApproved ? '#34c759' : '#f59e0b';
  const badgeText = isApproved ? '✓ DOSSIER D\'IDENTITÉ VALIDÉ & APPROUVÉ' : '⚠️ MISE À JOUR DE VOS DOCUMENTS REQUISE';
  const titleText = isApproved ? 'Félicitations, votre compte est validé !' : 'Votre dossier d\'identité n\'a pas pu être validé';

  return `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${isApproved ? 'Compte VIP Connect Validé' : 'Mise à jour requise VIP Connect'}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0b0c10; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f0f0f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #0b0c10; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 620px; background-color: #12141c; border-radius: 16px; border: 1px solid ${accentColor}; overflow: hidden; box-shadow: 0 10px 40px rgba(0,0,0,0.8);">
          
          <!-- En-tête de marque VIP -->
          <tr>
            <td style="background: linear-gradient(135deg, #181a24 0%, #202434 100%); padding: 26px 30px; border-bottom: 2px solid ${accentColor};">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size: 24px; font-weight: 800; color: #c5a880; letter-spacing: 2px;">★ VIP CONNECT</div>
                    <div style="font-size: 11px; color: #a0aec0; text-transform: uppercase; letter-spacing: 1.5px; margin-top: 4px;">Service Première Classe • Douala ↔ Yaoundé</div>
                  </td>
                  <td align="right">
                    <span style="display: inline-block; background-color: ${isApproved ? 'rgba(52, 199, 89, 0.15)' : 'rgba(245, 158, 11, 0.15)'}; border: 1px solid ${accentColor}; color: ${accentColor}; font-size: 11px; font-weight: bold; padding: 6px 12px; border-radius: 6px; text-transform: uppercase; letter-spacing: 0.5px;">
                      ${isApproved ? 'Compte Vérifié' : 'Action Requise'}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Corps du message -->
          <tr>
            <td style="padding: 32px 30px 24px 30px;">
              
              <div style="margin-bottom: 22px;">
                <span style="display: inline-block; background: ${isApproved ? 'rgba(52, 199, 89, 0.12)' : 'rgba(245, 158, 11, 0.12)'}; color: ${accentColor}; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 10px;">
                  ${badgeText}
                </span>
                <h1 style="color: #ffffff; font-size: 22px; font-weight: 700; margin: 6px 0 12px 0; line-height: 1.3;">
                  ${titleText}
                </h1>
                <p style="color: #cbd5e0; font-size: 14px; line-height: 1.6; margin: 0;">
                  Bonjour <strong>${passengerName}</strong>,
                </p>
              </div>

              ${isApproved ? `
                <p style="color: #cbd5e0; font-size: 14px; line-height: 1.6; margin: 0 0 20px 0;">
                  Nous avons le plaisir de vous confirmer que vos documents d'identité ont été vérifiés et certifiés conformes par notre équipe administrative. Votre compte <strong>VIP Connect</strong> est maintenant officiellement activé.
                </p>

                <!-- Bloc des privilèges débloqués -->
                <div style="background-color: #181a24; border-radius: 12px; padding: 20px; margin-bottom: 25px; border: 1px solid rgba(197, 168, 128, 0.3);">
                  <div style="font-size: 13px; font-weight: bold; color: #c5a880; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 14px;">
                    Vos avantages Première Classe débloqués :
                  </div>
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                    <tr>
                      <td style="padding: 6px 0; font-size: 13px; color: #f0f0f0;">
                        <span style="color: #34c759; margin-right: 8px;">✓</span> <strong>Réservation instantanée :</strong> Accès direct à l'ensemble de nos départs Douala ↔ Yaoundé.
                      </td>
                    </tr>
                    <tr>
                      <td style="padding: 6px 0; font-size: 13px; color: #f0f0f0;">
                        <span style="color: #34c759; margin-right: 8px;">✓</span> <strong>Choix du siège garanti :</strong> Sélection de votre place favorite dans nos navettes privatisées 3 passagers.
                      </td>
                    </tr>
                    <tr>
                      <td style="padding: 6px 0; font-size: 13px; color: #f0f0f0;">
                        <span style="color: #34c759; margin-right: 8px;">✓</span> <strong>Billetterie dématérialisée :</strong> Réception automatique de votre billet officiel avec QR Code sécurisé.
                      </td>
                    </tr>
                  </table>
                </div>

                <!-- Bouton d'action Réservation -->
                <div style="text-align: center; margin: 28px 0 15px 0;">
                  <a href="${appUrl}" style="display: inline-block; background: linear-gradient(135deg, #c5a880 0%, #a88d65 100%); color: #0b0c10; font-size: 15px; font-weight: 800; text-decoration: none; padding: 14px 34px; border-radius: 8px; box-shadow: 0 4px 20px rgba(197, 168, 128, 0.4); text-transform: uppercase; letter-spacing: 1px;">
                    Réserver ma navette maintenant →
                  </a>
                </div>
              ` : `
                <p style="color: #cbd5e0; font-size: 14px; line-height: 1.6; margin: 0 0 18px 0;">
                  Notre équipe administrative a examiné les documents d'identité soumis pour votre profil, mais n'a malheureusement pas pu valider votre dossier pour le motif suivant :
                </p>

                <!-- Bloc du motif de rejet -->
                <div style="background-color: rgba(245, 158, 11, 0.08); border-radius: 10px; padding: 18px 20px; margin-bottom: 22px; border: 1px solid rgba(245, 158, 11, 0.35);">
                  <div style="font-size: 12px; font-weight: 700; color: #f59e0b; text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 8px;">
                    Motif de non-conformité :
                  </div>
                  <div style="font-size: 14px; color: #ffffff; font-weight: 500; line-height: 1.5; font-style: italic;">
                    « ${motif} »
                  </div>
                </div>

                <!-- Étapes de mise à jour -->
                <div style="background-color: #181a24; border-radius: 12px; padding: 20px; margin-bottom: 25px; border: 1px solid rgba(197, 168, 128, 0.25);">
                  <div style="font-size: 13px; font-weight: bold; color: #c5a880; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 12px;">
                    Comment régulariser votre dossier en 1 minute :
                  </div>
                  <ol style="margin: 0; padding-left: 20px; color: #cbd5e0; font-size: 13px; line-height: 1.7;">
                    <li>Connectez-vous à la plateforme VIP Connect et ouvrez la rubrique <strong>« Mon KYC »</strong>.</li>
                    <li>Prenez une photo claire, bien nette et cadrée de votre pièce d'identité (CNI recto/verso ou Passeport).</li>
                    <li>Réalisez un selfie net et bien éclairé avec le visage dégagé.</li>
                    <li>Validez le formulaire pour renvoyer votre dossier à l'administration.</li>
                  </ol>
                </div>

                <!-- Bouton d'action Mise à jour -->
                <div style="text-align: center; margin: 28px 0 15px 0;">
                  <a href="${appUrl}" style="display: inline-block; background: linear-gradient(135deg, #f59e0b 0%, #d97706 100%); color: #0b0c10; font-size: 15px; font-weight: 800; text-decoration: none; padding: 14px 34px; border-radius: 8px; box-shadow: 0 4px 20px rgba(245, 158, 11, 0.4); text-transform: uppercase; letter-spacing: 1px;">
                    Mettre à jour mes pièces d'identité →
                  </a>
                </div>
              `}

              <div style="font-size: 12px; color: #718096; text-align: center; margin-top: 25px; line-height: 1.5;">
                Pour toute question ou assistance concernant votre dossier, notre service conciergerie est à votre écoute 7j/7 (WhatsApp) au <strong>+237 656 70 13 77</strong>.
              </div>

            </td>
          </tr>

          <!-- Pied de page VIP -->
          <tr>
            <td style="background-color: #0d0f15; padding: 20px 30px; border-top: 1px solid rgba(197, 168, 128, 0.2); text-align: center;">
              <div style="font-size: 12px; color: #c5a880; font-weight: bold; letter-spacing: 1px; margin-bottom: 4px;">VIP CONNECT PREMIÈRE CLASSE</div>
              <div style="font-size: 11px; color: #718096; line-height: 1.5;">
                Liaisons privatisées Douala ↔ Yaoundé par autoroute • Boissons offertes • Sécurité garantie
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}

function buildReminderEmailHtml(data) {
  const isUrgent = data.reminderType === '1h';
  const badgeText = isUrgent ? '🚨 DÉPART DANS MOINS D UNE HEURE' : '⏰ RAPPEL : DÉPART DANS MOINS DE 2 HEURES';
  const badgeColor = isUrgent ? '#ef4444' : '#f59e0b';

  return `
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <title>Rappel de départ VIP Connect</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0b0c10; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f0f0f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color: #0b0c10; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #12141c; border-radius: 16px; border: 1px solid ${badgeColor}; overflow: hidden; box-shadow: 0 10px 40px rgba(0,0,0,0.8);">
          <tr>
            <td style="background-color: #181a24; padding: 22px 25px; border-bottom: 2px solid ${badgeColor};">
              <span style="display: inline-block; background-color: rgba(245, 158, 11, 0.15); border: 1px solid ${badgeColor}; color: ${badgeColor}; font-size: 11px; font-weight: bold; padding: 6px 12px; border-radius: 6px; text-transform: uppercase;">
                ${badgeText}
              </span>
              <div style="font-size: 22px; font-weight: 800; color: #ffffff; margin-top: 10px;">Votre Navette VIP Part Bientôt</div>
            </td>
          </tr>

          <tr>
            <td style="padding: 25px 25px 15px 25px;">
              <p style="color: #cbd5e0; font-size: 14px; line-height: 1.6; margin: 0 0 15px 0;">
                Bonjour <strong>${data.passengerName || 'Voyageur VIP'}</strong>,<br>
                Nous vous rappelons que votre départ pour <strong>${data.route}</strong> est prévu à <strong>${data.time}</strong> aujourd'hui (${data.date}).
              </p>

              <div style="background-color: #191c28; border-radius: 10px; padding: 18px; margin-bottom: 20px; border: 1px solid rgba(197, 168, 128, 0.25);">
                <div style="font-size: 12px; color: #a0aec0; margin-bottom: 6px;">Référence Billet : <strong style="color: #ffffff; font-family: monospace;">${data.resId || 'N/A'}</strong></div>
                <div style="font-size: 14px; color: #ffffff; margin-bottom: 6px;">Trajet : <strong>${data.route}</strong></div>
                <div style="font-size: 16px; color: #c5a880; font-weight: bold;">Heure de Départ : ${data.time}</div>
                <div style="font-size: 13px; color: #a0aec0; margin-top: 6px;">Place : <strong>${data.seatLabel || data.seatId || 'Siège Confirmé'}</strong> (Véhicule VIP #${data.vehicleId || 1})</div>
              </div>

              <div style="background-color: #1e2230; border-left: 4px solid #c5a880; padding: 15px; border-radius: 6px;">
                <strong style="color: #ffffff; font-size: 13px; display: block; margin-bottom: 6px;">Consignes avant votre arrivée :</strong>
                <ul style="margin: 0; padding-left: 18px; font-size: 12px; color: #cbd5e0; line-height: 1.5;">
                  <li>Munissez-vous de votre pièce d'identité originale validée (CNI ou Passeport).</li>
                  <li>Présentez votre billet officiel (ou QR Code) depuis votre smartphone.</li>
                  <li>Présentez-vous au point d'embarquement 15 minutes avant le départ.</li>
                </ul>
              </div>
            </td>
          </tr>

          <tr>
            <td style="padding: 20px 25px; text-align: center; border-top: 1px solid rgba(255,255,255,0.06); font-size: 11px; color: #718096;">
              <p style="margin: 0;">Assistance et Conciergerie VIP Connect (WhatsApp) : <strong>+237 656 70 13 77</strong></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}

function buildDriverInviteHtml(data) {
  return `
<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><title>Accès Espace Chauffeur VIP Connect</title></head>
<body style="margin:0;padding:0;background:#0b0c10;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#f0f0f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:30px 15px;">
    <tr><td align="center">
      <table role="presentation" width="100%" style="max-width:600px;background:#12141c;border-radius:16px;border:1px solid #c5a880;overflow:hidden;">
        <tr>
          <td style="background:#181a24;padding:24px 28px;border-bottom:2px solid #c5a880;">
            <div style="font-size:22px;font-weight:800;color:#c5a880;letter-spacing:1.5px;">★ VIP CONNECT — ESPACE CHAUFFEUR</div>
            <div style="font-size:12px;color:#a0aec0;margin-top:4px;">Invitation officielle d'activation de votre compte chauffeur</div>
          </td>
        </tr>
        <tr>
          <td style="padding:26px 28px;">
            <h2 style="color:#fff;margin:0 0 12px;">Bonjour ${data.driverName},</h2>
            <p style="color:#cbd5e0;font-size:14px;line-height:1.6;">
              L'administration <strong>VIP Connect</strong> vient de vous créer votre accès chauffeur officiel.<br>
              Véhicule assigné : <strong style="color:#c5a880;">${data.vehicleName}</strong><br>
              Identifiant de connexion : <strong>${data.email}</strong> (ou votre téléphone <strong>${data.phone || ''}</strong>)
            </p>
            <p style="color:#cbd5e0;font-size:14px;line-height:1.6;">
              Cliquez sur le bouton ci-dessous pour <strong>créer votre mot de passe personnel</strong> et accéder à votre Espace Chauffeur (suivi GPS en direct et gestion des départs) :
            </p>
            <div style="text-align:center;margin:26px 0;">
              <a href="${data.setupUrl}" style="display:inline-block;background:linear-gradient(135deg,#f6e7c1,#c5a880);color:#111118;font-size:15px;font-weight:800;text-decoration:none;padding:14px 32px;border-radius:10px;">
                Créer mon mot de passe Chauffeur →
              </a>
            </div>
            <p style="font-size:12px;color:#94a3b8;">Ce lien est personnel et à durée limitée. S'il a expiré, ouvrez l'application et choisissez « Activer mon compte chauffeur » pour recevoir un code.</p>
            <p style="font-size:12px;color:#94a3b8;word-break:break-all;">
              Si le bouton ne s'ouvre pas, copiez ce lien : <a href="${data.setupUrl}" style="color:#c5a880;">${data.setupUrl}</a>
            </p>
          </td>
        </tr>
        <tr>
          <td style="background:#0d0f15;padding:16px 28px;text-align:center;font-size:11px;color:#718096;border-top:1px solid rgba(255,255,255,0.08);">
            Assistance VIP Connect (WhatsApp) : <strong>+237 656 70 13 77</strong>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function buildSosHtml(data) {
  return `
<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><title>ALERTE SOS VIP Connect</title></head>
<body style="margin:0;padding:20px;background:#1a0505;font-family:Arial,sans-serif;color:#fff;">
  <div style="max-width:600px;margin:0 auto;background:#181014;border:2px solid #ef4444;border-radius:14px;padding:24px;">
    <div style="background:#ef4444;color:#fff;padding:10px 16px;border-radius:8px;font-weight:900;font-size:18px;text-align:center;">
      🚨 ALERTE SOS DÉCLENCHÉE PAR UN PASSAGER
    </div>
    <p style="font-size:15px;margin-top:18px;">Un client vient de maintenir le bouton <strong>SOS (3 secondes)</strong> dans l'application VIP Connect :</p>
    <div style="background:#261215;border:1px solid #ef4444;border-radius:10px;padding:16px;line-height:1.8;font-size:14px;">
      <strong>Passager :</strong> ${data.userName || 'Client VIP'}<br>
      <strong>Téléphone :</strong> ${data.userPhone || 'N/A'}<br>
      <strong>Email :</strong> ${data.userEmail || 'N/A'}<br>
      <strong>Heure :</strong> ${data.when}<br>
      <strong>Localisation GPS :</strong> ${data.lat && data.lng ? `${data.lat}, ${data.lng}` : 'Indisponible'}
    </div>
    ${data.lat && data.lng ? `<div style="text-align:center;margin-top:20px;"><a href="https://www.google.com/maps?q=${data.lat},${data.lng}" style="display:inline-block;background:#ef4444;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:800;">📍 Voir sa position sur Google Maps</a></div>` : ''}
  </div>
</body></html>`;
}

module.exports = {
  seatLabel,
  ticketHtml: safe(buildTicketEmailHtml),
  kycHtml: safe(buildKycStatusEmailHtml),
  reminderHtml: safe(buildReminderEmailHtml),
  driverInviteHtml: safe(buildDriverInviteHtml),
  sosHtml: safe(buildSosHtml)
};
