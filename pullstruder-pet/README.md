# Pullstruder PET — Dossier Complet du Projet

Ce répertoire regroupe l'ensemble des ressources pour construire votre **Pullstruder PET** (recyclage de bouteilles PET en filament 1,75 mm à partir d'une Anet A8 récupérée, d'une imprimante Creality et d'un ESP32).

## Contenu du dossier

- **`index.html`** : Galerie interactive pour visualiser et télécharger toutes les planches et fichiers.
- **`planches/`** : 3 planches graphiques haute résolution (format 16:9) prêtes à imprimer pour l'atelier :
  1. `planche_1_securite_mecanique.jpg` — Sécurité électrique préalable & Architecture mécanique sur planche bois (60 × 30 cm).
  2. `planche_2_cablage_esp32.jpg` — Schéma de câblage complet (PSU 12V, Buck 12V→5V, ESP32, MOSFET IRLZ44N, NTC 100k, Driver A4988/TMC2208, NEMA 17, option Pi Zero 2 W).
  3. `planche_3_mise_en_route_reglages.jpg` — 4 étapes de démarrage, tableau de dépannage rapide & paramètres d'impression Creality.
- **`stl/`** : 7 pièces mécaniques modélisées au format `.stl` (dimensions en mm, axe de filament à Z = 55 mm) :
  - `01_guide_ruban_pet.stl` — Support de guidage du ruban (8–10 mm) avant la buse.
  - `02_support_bloc_chauffe.stl` — Berceau de maintien du bloc de chauffe (prévoir une cale isolante/bois ou impression en PETG/ABS/ASA).
  - `03_bobine_tirage.stl` — Bobine d'enroulement motorisée (Ø72 mm, alésage Ø8 mm).
  - `04_pignon_nema17_12T.stl` — Pignon moteur NEMA 17 (12 dents, module 1,5, alésage 5,1 mm).
  - `05_roue_reducteur_120T.stl` — Grande roue dentée réducteur 1:10 (120 dents, module 1,5, alésage 8,1 mm).
  - `06_support_nema17.stl` — Équerre de fixation pour moteur NEMA 17 sur la planche bois.
  - `07_support_bobine_entree.stl` — Support pour la bobine de ruban PET d'entrée (alésage M8).
- **`firmware/esp32_pullstruder.ino`** : Code source Arduino/ESP32 pour la régulation PID de la chauffe et la commande du moteur pas-à-pas.

## Paramètres d'impression recommandés (Creality) pour les STL

- **Matériau** : PETG (ou ABS/ASA pour `02_support_bloc_chauffe.stl` proche de la zone chaude).
- **Hauteur de couche** : `0,2 mm`
- **Périmètres (murs)** : `4` (pour la solidité des engrenages et supports).
- **Remplissage (Infill)** : `40 %` à `60 %` (géroïde ou cubique) pour les engrenages et équerres.
- **Supports** : Non requis (pièces orientées à plat sur `Z = 0`).
