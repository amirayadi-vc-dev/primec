# Prime Cars — site vitrine statique (Netlify)

Un seul fichier à publier : `index.html`. Il est autonome : les données des véhicules
et des réseaux sociaux sont intégrées dans la page, sans backend. Le formulaire de
réservation (acompte) est masqué.

## Back-office et vue statique

Avec le serveur local (`npm start`), <http://localhost:3000/allani> est le back-office
Prime Cars. Connectez-vous avec le mot de passe
administrateur configuré pour ajouter des véhicules et des photos, modifier les réseaux
sociaux et utiliser les autres formulaires. Copier `.env.example` vers `.env` et définir
`ADMIN_PASSWORD` avec au moins 12 caractères avant de démarrer le serveur.

### Utiliser PostgreSQL

Avec Node.js 22 ou plus récent, renseigner `DATABASE_URL` (connexion directe) et
`DATABASE_URL_POOLED` (connexion de l'application) dans `.env`, puis exécuter :

```
npm install
npm run db:seed
npm start
```

Le premier import copie les données locales et les photos référencées uniquement si
les tables de l'application sont vides ; une base déjà initialisée n'est pas écrasée.
Les véhicules, réseaux sociaux, réglages, rendez-vous, réservations et photos sont
ensuite stockés dans PostgreSQL. Sans URL de base de données, l'application conserve
le stockage local en fichiers. `.env` est ignoré par Git : ne pas publier les URL ni
les intégrer dans une page HTML.

Le serveur doit être redémarré après un changement de configuration. L'export
statique et sa démo ne se connectent pas à la base : leur contenu est une copie
prise lors de la génération.

Le fichier généré `allani/index.html` est une **démo publique interactive**, sans API.
Son écran de connexion est fictif : tout texte non vide est accepté, sans vérification
ni protection. Ne saisissez pas de vrai mot de passe. La déconnexion revient à l'écran
de connexion ; l'actualisation efface les modifications de la démo.
Il contient une copie du catalogue et des réseaux sociaux, mais aucun
rendez-vous ni réservation réels. Les formulaires permettent d'ajouter, modifier et supprimer
des véhicules, de sélectionner des photos avec aperçu, de gérer les rendez-vous et de tester
les réglages des réseaux sociaux, du site vitrine et de Google Analytics. Les photos sont
facultatives dans la démo ; les autres contrôles de saisie restent actifs.
Toutes les modifications restent en mémoire et sont effacées à l'actualisation :
aucun fichier, suivi Analytics, publication ou backend n'est modifié. Les boutons de génération
simulent uniquement l'action. Les réservations conservent leur bouton de données fictives.
L'adaptateur en mémoire est dans `demo-admin.js`, intégré à la page par `sync.js`.
Pour publier cette démo sur un hébergement statique,
déployer le dossier `front-office` entier : la page sera accessible à `/allani/` sur cet
hébergement. Elle n'est pas protégée par mot de passe et ne modifie pas les données réelles.
Régénérer avec `node front-office/sync.js` après modification des données.
Le sélecteur FR / EN / عربي partage la langue mémorisée avec le site ; les traductions
propres au back-office sont dans `admin-i18n.js`.
L'en-tête et le menu restent visibles pendant le défilement du contenu. Sur ordinateur,
la barre latérale regroupe les pages par activité et peut être réduite ; ses liens défilent
indépendamment du contenu. Sur mobile, le bouton ouvre un panneau superposé sans déplacer
la page ; un choix, un appui hors du panneau ou Échap le referme.
Le tableau de bord (indicateurs clés, activité sur 6 mois, points d'attention, prochains
rendez-vous, dernières réservations, répartitions du catalogue) est calculé dans `admin.html`
à partir des données réelles ; sans rendez-vous ni réservation, le graphique d'activité affiche
des valeurs d'exemple signalées « Données démo ».

## Déployer sur Netlify

Ouvrir <https://app.netlify.com/drop> et déposer `index.html`.

## Modifier les données

Depuis le back-office (`npm start`, puis <http://localhost:3000/allani?section=static-site>) :
la section **Site vitrine** permet de modifier le téléphone, WhatsApp, l'e-mail, l'adresse publique,
le titre, la description et l'image de fond de l'accueil. Pour changer l'image, choisissez
un fichier JPG, PNG ou WebP (8 Mo maximum), vérifiez l'aperçu puis cliquez sur
**Enregistrer et régénérer**. Le bouton **Rétablir l’image par défaut** permet de revenir
à l'image d'origine après enregistrement. L'image enregistrée apparaît sur le site servi
par Node et est intégrée à `front-office/index.html` lors de la génération ; une image
volumineuse augmente donc la taille du fichier publié. L'aperçu des liens partagés reste
configuré séparément. Les anciennes images téléversées restent stockées lorsqu'elles sont
remplacées ou que l'image par défaut est rétablie.
Après une modification des véhicules ou des réseaux sociaux, cliquer sur
« Régénérer avec les données actuelles », puis republier le dossier `front-office`.
Les réglages sont enregistrés dans PostgreSQL si la base est configurée, sinon dans
`data/static-site.json`.

### Réseaux sociaux et véhicules

La page **Réseaux sociaux** propose des cartes Instagram, Facebook et TikTok avec un
lien de vérification du profil. Instagram et TikTok acceptent un nom d'utilisateur,
`@compte` ou un lien de profil complet. Ajoutez jusqu'à 24 publications, vérifiez les
liens et utilisez les flèches pour les réordonner. Les vidéos TikTok utilisent le
lecteur officiel ; collez une URL complète `https://www.tiktok.com/@compte/video/ID`
(les liens courts ne sont pas pris en charge). Les lives Instagram et TikTok
s'ouvrent sur leur plateforme ; Facebook conserve son lecteur intégré.
Sur l'accueil, les publications Instagram, Facebook et TikTok défilent
verticalement dans une zone limitée en hauteur, même lorsque leur nombre augmente.
Le bouton d'enregistrement et l'annulation indiquent les changements non enregistrés.

Pour afficher automatiquement les publications Facebook et Instagram sur le site **servi
par Node**, créer une application Meta avec Facebook Login for Business, renseigner
`META_APP_ID`, `META_APP_SECRET` et l'origine HTTPS publique `BASE_URL` dans
l'environnement du serveur, puis autoriser exactement
`https://votre-domaine/api/admin/meta/callback` dans les URI OAuth valides de l'application.
Les autorisations demandées sont `pages_show_list`, `pages_read_engagement` et
`instagram_basic` (approbation Meta/App Review nécessaire pour les utilisateurs hors
rôles de l'application). Dans le back-office, ouvrir **Réseaux sociaux**, cliquer sur
**Connecter Facebook et Instagram**, autoriser l'accès, puis choisir la Page si plusieurs
sont disponibles. Le compte Instagram doit être **Business ou Creator**, lié à cette
Page ; les comptes personnels et profils Facebook personnels ne sont pas accessibles
par cette API. Les posts publics de la Page et du compte Instagram lié sont relus
au premier chargement puis au maximum toutes les 15 minutes lorsqu'un visiteur charge
la section ; le bouton **Actualiser** force une nouvelle lecture. Les liens ajoutés
manuellement (dont TikTok) restent disponibles à côté des posts synchronisés.
La connexion est stockée côté serveur seulement ; ne publiez jamais `data/meta-auth.json`.
Le site statique exporté est un instantané : il ne peut pas renouveler automatiquement
les publications sans serveur ; utilisez le site Node pour ce comportement.

La page **Ajouter un véhicule** regroupe identité, caractéristiques/prix et photos.
La **Transmission** peut être définie sur Manuelle ou Automatique ; laissée vide,
elle apparaît « À confirmer » sur la fiche, y compris pour les anciennes annonces.
Le champ facultatif **Regional specs :** indique les spécifications régionales
(GCC, Chinese, American, Canadian, European, Japanese, Korean ou Other).
**Localisation du véhicule** indique où
il se trouve (France, Émirats arabes unis ou Corée) et reste utilisée pour le transport.
Pour la Corée, le transport est indiqué « Sur devis » : aucun tarif n'est supposé.
Les véhicules existants conservent leur localisation ; leurs spécifications restent
à confirmer tant qu'elles n'ont pas été renseignées.
Dans les données, `origin` conserve la localisation historique et `carOrigin` contient
les spécifications régionales ; ce dernier champ peut être vide.
Le champ facultatif **Couleur** propose des suggestions illustrées dans la langue choisie,
filtrables en saisissant un nom en français, anglais ou arabe. Il accepte aussi une teinte
personnalisée. La couleur apparaît dans le catalogue et sur la fiche du véhicule ; les annonces
sans couleur indiquent « À confirmer ». Les teintes personnalisées restent affichées telles
qu'elles ont été saisies, sans pastille de couleur.
Les photos peuvent être ajoutées en plusieurs sélections ou par glisser-déposer :
25 maximum, 8 Mo chacune, JPG/PNG/WebP. Choisissez la photo principale ou retirez
une photo avant d'enregistrer. En modification, les photos actuelles restent
conservées tant qu'aucune nouvelle sélection n'est enregistrée ; une nouvelle
sélection remplace toute la galerie. L'aperçu de l'annonce est visible sur ordinateur.
Le bouton **Modifier** de la liste ouvre directement le formulaire prérempli.

Sans base de données, on peut modifier `data/cars.json`, `data/social.json`,
`data/static-site.json` ou `index.html` à la racine, puis régénérer. Lorsque
PostgreSQL est configuré, le générateur lit la base et non les fichiers JSON :

```
node front-office/sync.js
```

(On peut aussi éditer directement le bloc `window.SITE_DATA` en haut de `front-office/index.html`.)
## SEO et aperçu des liens

`index.html` contient : titre, description, balises Open Graph / Twitter (aperçu avec image
quand le lien est partagé sur WhatsApp, Facebook, Messenger, LinkedIn…), favicon et données
structurées schema.org (concessionnaire + véhicules). Titre, description et adresse du site :
section **Site vitrine** du back-office (ou `data/static-site.json`) ; image : en haut de `sync.js`.

Une fois l'adresse Netlify connue, la renseigner dans le back-office, ou en ligne de commande
(prioritaire sur le réglage enregistré) :

```
node front-office/sync.js https://votre-site.netlify.app
```

Tester l'aperçu : <https://developers.facebook.com/tools/debug/> (bouton « Scrape Again »
pour vider le cache de Facebook/WhatsApp).
## Google Analytics

Page **Google Analytics** du back-office (<http://localhost:3000/allani?section=analytics>) :
elle affiche les statistiques sans proposer de réglage de l'ID de suivi aux gestionnaires.
Le conteneur GTM `GTM-5JZR3S3Q` reste configuré par défaut (PostgreSQL ou `data/analytics.json`).
Le suivi couvre le site (accueil, catalogue, fiches véhicules, importation, `/info`, `/qr`, `/qrcode`)
et les sections du back-office (`/allani`). Le bandeau de consentement (FR / EN / AR) s'affiche ;
aucun tag n'est chargé avant « Accepter ». Le lien « Cookies » permet de changer d'avis.
Le réglage de l'ID reste disponible via `PUT /api/admin/analytics` pour la maintenance technique ;
un ID vide rétablit le conteneur par défaut. Code : `front-office/analytics.js`.

La section Analytics affiche les données réelles des 30 derniers jours quand l'API de rapports GA4
est configurée et que des données sont disponibles. Sinon, elle affiche un message d'indisponibilité
sans statistiques fictives.

Chaque page vue envoie (paramètres GA4, ou variables `dataLayer` avec GTM) : `page_type`
(`accueil`, `catalogue`, `vehicule`, `livraison`, `info`, `qrcode`, `admin`), `page_title` (Accueil,
Catalogue, Importation, nom du véhicule ou section du back-office), `page_location`, `page_path`
(avec `?screen=…&id=…`), `admin_section`, `vehicle_id` et `language`. Les sections du back-office
envoient un événement de page virtuelle quand on navigue entre elles. Visiteurs, sessions, durée,
sources, appareils et pays sont ensuite calculés automatiquement dans GA4.

Dans GTM, publier une balise **Google Tag** avec l'ID `G-…` du flux GA4 et une balise événement
GA4 déclenchée sur `virtual_page_view` pour les navigations du back-office. Ajouter les variables
*Data Layer* `page_title`, `page_location`, `page_type`, `admin_section` et `vehicle_id` aux événements.
Le fichier `docs/gtm-container-prime-cars.json` contient ces balises, déclencheurs et variables
(ID `G-R735WZFMXR`) : GTM › Administration › Importer un conteneur › Fusionner.

Pour afficher les vraies statistiques dans la section Analytics du back-office, renseigner
`GA4_PROPERTY_ID` et `GA4_CREDENTIALS` (ou `GA4_CREDENTIALS_FILE`) dans `.env` : voir `.env.example`.
Le compte de service doit avoir le rôle **Lecteur** sur la propriété GA4 et l'API
*Google Analytics Data API* doit être activée dans son projet Google Cloud.

## Langues (FR / EN / عربي)

Sélecteur en haut de page ; le choix est mémorisé, et un lien peut forcer la langue avec
`?lang=en` ou `?lang=ar` (l'arabe passe la page en droite-à-gauche).
Les traductions sont dans `i18n.js` (à la racine, partagé avec la version serveur) (dictionnaire `DICT` : texte français -> [anglais, arabe]).
Si un texte est ajouté ou modifié dans la page, ajouter sa traduction dans `DICT` puis régénérer.

## Description des véhicules

Champ `description` de chaque véhicule dans le stockage utilisé, en trois langues :
`"description": { "fr": "...", "en": "...", "ar": "..." }` — puis régénérer.
## Page liens et QR code

La génération produit aussi :

- `info/index.html` : page « liens » (logo, accès au catalogue, Instagram, Facebook, TikTok,
  WhatsApp, appel, e-mail), en FR / EN / عربي. Un réseau sans compte renseigné affiche
  « Bientôt disponible » ; les comptes se règlent dans la page **Réseaux sociaux** du back-office.
  Le lien vers le catalogue revient à la racine du domaine courant, indépendamment de
  l'adresse publique configurée pour le QR code et les métadonnées.
- `qr/qr-code.svg` : QR code vers `<adresse du site>/info/` (logo au centre, correction d'erreur H).
- `qr/index.html` : carte A6 prête à imprimer avec le QR code et un lien de téléchargement du SVG.
- `qrcode/index.html` et `qrcode/qr-code.svg` : la même carte et son QR code, accessibles
  à `/qrcode/` sur le site statique. Sur le site Node, `/qrcode` et `/qrcode/`
  affichent la carte à jour ; `/qrcode/qr-code.svg` permet de télécharger le QR code.
- `qrcode/fares-allani/` et `qrcode/adel-rjaibi/` : deux cartes A6 individuelles,
  portant respectivement les noms Fares Allani et Adel Rjaibi. Leurs QR codes
  pointent tous deux vers la même page `/info/` et le SVG se télécharge depuis chaque carte.
  Ces chemins fonctionnent aussi sur le site Node.

Le QR code dépend de l'adresse publique du site (section **Site vitrine** ou
`node front-office/sync.js https://votre-site`). Sans adresse, il pointe vers
`https://example.com/info/` et la carte affiche un avertissement : ne pas l'imprimer.
Sur le site Node, l'adresse du back-office est prioritaire ; à défaut, le QR code pointe vers
`https://primecar-uae-tunis.com/info/`. Vous pouvez aussi configurer une autre adresse publique
dans **Site vitrine** (sans `/info`).
Pour publier ces pages, déployer le dossier `front-office` entier. Code : `info-page.js`.

## Logo et thème

Logo : `front-office/assets/logo.jpg` (intégré en base64 dans la page, pas besoin de l'envoyer).
Palette noir / rouge / argent : variables `COLOR_MAP` et `THEME_CSS` en haut de `sync.js`.
Pour changer de logo, remplacer `assets/logo.jpg` (fond noir, ~400×128 px) puis régénérer.
## Contact (appel, WhatsApp, SMS, e-mail)

Numéros et e-mail : section **Site vitrine** du back-office (enregistrés dans PostgreSQL ou `data/static-site.json` ;
l'e-mail `contact@example.com` est provisoire).
Boutons sur la fiche véhicule (message pré-rempli avec la voiture), la page Importation et le pied de page ;
messages pré-remplis dans `front-office/contact.js` (FR / EN / AR).