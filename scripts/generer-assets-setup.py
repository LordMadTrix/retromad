# generer-assets-setup.py
# Genere les images d'habillage NSIS de l'installeur RetroMad aux couleurs
# Forge (charbon / braise, bindrune Kenaz+Uruz) :
#   setup/assets/header.bmp  (164 x 57)  - bandeau haut des pages NSIS
#   setup/assets/sidebar.bmp (164 x 314) - image laterale page d'accueil/fin
# Sources : polices et bindrune du theme Brandir (public/themes/Brandir).
# Aucun service externe. Reproductible : python scripts/generer-assets-setup.py
import os
import sys

from PIL import Image, ImageDraw, ImageFont

PROJET = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRANDIR = os.path.join(PROJET, "public", "themes", "Brandir")
SORTIE = os.path.join(PROJET, "setup", "assets")

CHARBON_HAUT = (23, 18, 13)     # #17120d
CHARBON_BAS = (11, 9, 7)        # #0b0907
BRAISE = (255, 122, 26)         # #ff7a1a
BRAISE_CLAIRE = (255, 170, 80)  # #ffaa50
CREME = (245, 234, 220)
GRIS = (168, 152, 134)


def degrade(w, h, haut, bas):
    img = Image.new("RGB", (w, h), haut)
    px = img.load()
    for y in range(h):
        t = y / max(h - 1, 1)
        c = tuple(int(haut[i] + (bas[i] - haut[i]) * t) for i in range(3))
        for x in range(w):
            px[x, y] = c
    return img


def police(nom, taille):
    chemin = os.path.join(BRANDIR, "fonts", nom)
    return ImageFont.truetype(chemin, taille)


def police_ajustee(nom, texte, taille_max, largeur_max):
    """Reduit la taille jusqu'a ce que le texte tienne dans largeur_max."""
    d = ImageDraw.Draw(Image.new("RGB", (10, 10)))
    taille = taille_max
    while taille > 6:
        f = police(nom, taille)
        if d.textlength(texte, font=f) <= largeur_max:
            return f
        taille -= 1
    return police(nom, taille)


def bindrune(hauteur):
    """Bindrune du theme, fond rendu transparent si possible, redimensionnee."""
    img = Image.open(os.path.join(BRANDIR, "images", "bindrune.png")).convert("RGBA")
    # Le PNG du theme est sur fond charbon : on le rend transparent par
    # distance au noir pour pouvoir le poser sur le degrade.
    datas = img.getdata()
    nouveaux = []
    for r, g, b, a in datas:
        lum = max(r, g, b)
        alpha = 0 if lum < 18 else min(255, int((lum - 18) * 2.2))
        nouveaux.append((r, g, b, alpha))
    img.putdata(nouveaux)
    ratio = hauteur / img.height
    return img.resize((max(1, int(img.width * ratio)), hauteur), Image.LANCZOS)


def header():
    w, h = 164, 57
    img = degrade(w, h, CHARBON_HAUT, CHARBON_BAS)
    d = ImageDraw.Draw(img)
    b = bindrune(46)
    img.paste(b, (6, (h - 46) // 2), b)
    f_titre = police_ajustee("Cinzel-Bold.ttf", "RetroMad", 21, w - 48)
    d.text((44, 8), "RetroMad", font=f_titre, fill=CREME)
    f_sous = police_ajustee("SairaCondensed-Medium.ttf", "FORGÉ PAR BRANDIR", 11, w - 49)
    d.text((45, 36), "FORGÉ PAR BRANDIR", font=f_sous, fill=BRAISE_CLAIRE)
    d.line([(0, h - 2), (w, h - 2)], fill=BRAISE, width=2)
    return img


def sidebar():
    w, h = 164, 314
    img = degrade(w, h, CHARBON_HAUT, CHARBON_BAS)
    d = ImageDraw.Draw(img)
    b = bindrune(96)
    img.paste(b, ((w - b.width) // 2, 26), b)
    f_titre = police_ajustee("Cinzel-Black.ttf", "RetroMad", 24, w - 14)
    titre = "RetroMad"
    tw = d.textlength(titre, font=f_titre)
    d.text(((w - tw) / 2, 138), titre, font=f_titre, fill=CREME)
    f_ver = police("SairaCondensed-Medium.ttf", 13)
    ver = "VERSION 1.0.0"
    tw = d.textlength(ver, font=f_ver)
    d.text(((w - tw) / 2, 170), ver, font=f_ver, fill=GRIS)
    d.line([(28, 200), (w - 28, 200)], fill=BRAISE, width=2)
    f_bas = police_ajustee("SairaCondensed-SemiBold.ttf", "FORGÉ PAR BRANDIR", 15, w - 14)
    bas = "FORGÉ PAR BRANDIR"
    tw = d.textlength(bas, font=f_bas)
    d.text(((w - tw) / 2, 262), bas, font=f_bas, fill=BRAISE_CLAIRE)
    f_devise = police_ajustee("SairaCondensed-Medium.ttf", "LA FORGE DES JEUX RETRO", 11, w - 14)
    devise = "LA FORGE DES JEUX RETRO"
    tw = d.textlength(devise, font=f_devise)
    d.text(((w - tw) / 2, 282), devise, font=f_devise, fill=GRIS)
    d.line([(0, h - 2), (w, h - 2)], fill=BRAISE, width=2)
    return img


def main():
    if not os.path.isdir(BRANDIR):
        print("Theme Brandir introuvable :", BRANDIR)
        return 1
    os.makedirs(SORTIE, exist_ok=True)
    header().save(os.path.join(SORTIE, "header.bmp"))
    sidebar().save(os.path.join(SORTIE, "sidebar.bmp"))
    print("Assets generes dans", SORTIE)
    return 0


if __name__ == "__main__":
    sys.exit(main())
