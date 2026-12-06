/*
 * Orbite — module Salaire (vue #salaire de l'application).
 * Reprend l'interface testée du calculateur public, rattachée à l'application :
 * les commandes sont cherchées dans la vue, le profil sert de point de départ,
 * et l'augmentation indique désormais le changement éventuel de tranche d'impôt.
 * S'appuie uniquement sur les moteurs : moteurs/salaire/*.js et espace/js/orbite-calcul.js.
 */
(function () {
  "use strict";

  var P = window.PARAMETRES_PAIE;
  var C = window.CalculSalaire;
  var E = window.EtatSimulation;
  var doc = document;
  var R = doc.getElementById("vue-salaire");
  var O = window.OrbiteCalcul;
  function $(id) { return doc.getElementById(id); }
  var mouvementReduit = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

  /* ---------- Formats ---------- */
  function nbsp(s) { return s.replace(/ /g, " "); }
  var f3 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  var f2 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var f1 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var f0 = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });
  var fSaisie = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 });
  var fPct = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
  function dt3(v) { return nbsp(f3.format(C.arrondiMillime(v))); }
  function dt0(v) { return nbsp(f0.format(v)); }
  function pct(v) { return nbsp(fPct.format(v * 100)) + " %"; }
  function pct1(v) { return nbsp(f1.format(v * 100)) + " %"; }
  /* Brut trouvé par le calcul inverse : arrondi au millime supérieur, pour que le net soit bien atteint */
  function plafondMillime(v) { return Math.ceil(v * 1000 - 1e-6) / 1000; }
  function signe(v, fn) { return (v >= 0 ? "+" : "−") + (fn || dt3)(Math.abs(v)); }

  function lireMontant(texte) {
    var t = String(texte == null ? "" : texte).replace(/[\s  ]/g, "").replace(",", ".");
    if (t === "") return { vide: true, valide: true, valeur: 0 };
    var n = Number(t);
    if (!isFinite(n) || n < 0 || n > 1e9) return { vide: false, valide: false, valeur: 0 };
    return { vide: false, valide: true, valeur: n };
  }
  function radio(nom) { var r = R.querySelector('input[name="' + nom + '"]:checked'); return r ? r.value : null; }
  function cocher(nom, valeur) { var r = R.querySelector('input[name="' + nom + '"][value="' + valeur + '"]'); if (r) r.checked = true; }

  /* ---------- Bascules à pastille glissante ---------- */
  function placerPastille(groupe, animer) {
    var coche = groupe.querySelector("input:checked");
    var pastille = groupe.querySelector(".bascule__pastille");
    if (!coche || !pastille) return;
    var lab = coche.closest("label");
    if (!animer || mouvementReduit.matches) groupe.classList.add("sans-anim");
    pastille.style.setProperty("--x", (lab.offsetLeft - 4) + "px");
    pastille.style.setProperty("--l", lab.offsetWidth + "px");
    if (!animer || mouvementReduit.matches) requestAnimationFrame(function () { groupe.classList.remove("sans-anim"); });
  }
  function placerToutes(animer) { R.querySelectorAll(".bascule").forEach(function (g) { placerPastille(g, animer); }); }
  R.querySelectorAll(".bascule").forEach(function (g) {
    g.addEventListener("change", function () { placerPastille(g, true); });
  });
  var tailleTimer = null;
  window.addEventListener("resize", function () { placerToutes(false); clearTimeout(tailleTimer); tailleTimer = setTimeout(function () { if (dernier && !R.hidden) calculer(false); }, 200); });

  /* ---------- Formulaire ---------- */
  var form = $("formulaire");
  var compteurs = { enfants: 0, etudiants: 0, handicapes: 0, parents: 0, salaires: P.versements.parDefaut, bSalaires: P.versements.parDefaut };
  var MIN = { enfants: 0, etudiants: 0, handicapes: 0, parents: 0, salaires: P.versements.minimum, bSalaires: P.versements.minimum };
  var MAX = { enfants: 15, etudiants: 15, handicapes: 15, parents: 2, salaires: P.versements.maximum, bSalaires: P.versements.maximum };

  $("taux-at").value = nbsp(fSaisie.format(P.employeur.accidentTravail.tauxParDefaut * 100));
  doc.querySelectorAll("[data-annee]").forEach(function (el) { el.textContent = String(P.annee); });

  function lireEtat() {
    var at = lireMontant($("taux-at").value);
    function m(id) { var x = lireMontant($(id).value); return x.valide ? x.valeur : 0; }
    return {
      sens: radio("sens"),
      secteur: radio("secteur"),
      periode: radio("periode"),
      montant: lireMontant($("montant").value).valeur,
      nombreSalaires: compteurs.salaires,
      chefDeFamille: $("chef").checked,
      enfants: compteurs.enfants,
      etudiants: compteurs.etudiants,
      handicapes: compteurs.handicapes,
      parents: compteurs.parents,
      primesImposables: m("primes"),
      primesNonCotisables: m("non-cotisables"),
      avantagesNature: m("avantages"),
      indemnitesNonImposables: m("indemnites"),
      tauxAccidentTravailPct: at.vide || !at.valide || Math.abs(at.valeur - P.employeur.accidentTravail.tauxParDefaut * 100) < 1e-9 ? null : Math.min(at.valeur, P.employeur.accidentTravail.tauxMax * 100),
      industrieManufacturiere: $("industrie").checked,
      autresChargesPct: 0,
      autresChargesMontant: m("autres-dt"),
      /* Autres lignes de la fiche de paie : reprises du profil (elles ne se modifient que dans le profil). */
      retenuesSociales: somme(fiche.lignes.sociales),
      gainsNets: somme(fiche.lignes.gains),
      retenuesNettes: somme(fiche.lignes.nettes)
    };
  }
  /* Autres lignes de la fiche et impôt aligné, tels qu'enregistrés dans le profil. */
  var fiche = { lignes: { sociales: [], gains: [], nettes: [] }, impot: null };
  function somme(l) { return (l || []).reduce(function (t, x) { return t + (x.montant || 0); }, 0); }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function appliquerEtat(e) {
    function texte(id, v) { $(id).value = v ? nbsp(fSaisie.format(v)) : ""; }
    cocher("sens", e.sens);
    cocher("secteur", e.secteur);
    cocher("periode", e.periode);
    $("montant").value = nbsp(fSaisie.format(e.montant));
    compteurs.salaires = Math.max(MIN.salaires, Math.min(MAX.salaires, e.nombreSalaires || P.versements.parDefaut));
    $("chef").checked = !!e.chefDeFamille;
    ["enfants", "etudiants", "handicapes", "parents"].forEach(function (k) { compteurs[k] = Math.min(MAX[k], e[k] || 0); });
    texte("primes", e.primesImposables);
    texte("non-cotisables", e.primesNonCotisables);
    texte("avantages", e.avantagesNature);
    texte("indemnites", e.indemnitesNonImposables);
    $("taux-at").value = nbsp(fSaisie.format(e.tauxAccidentTravailPct == null ? P.employeur.accidentTravail.tauxParDefaut * 100 : e.tauxAccidentTravailPct));
    $("industrie").checked = !!e.industrieManufacturiere;
    /* Les autres charges se saisissent en DT : une ancienne simulation en % du brut est convertie en montant équivalent. */
    var autres = e.autresChargesMontant || 0;
    if (e.autresChargesPct > 0) {
      try {
        var cv = calculerEtat(Object.assign({}, e, { autresChargesPct: 0, autresChargesMontant: 0 }));
        var parAn = cv.r.annuel.brutTotal * e.autresChargesPct / 100;
        autres = C.arrondiMillime(autres + (e.periode === "annuel" ? parAn : parAn / 12));
      } catch (x) { /* calcul impossible : on garde le montant seul */ }
    }
    texte("autres-dt", autres);
    $("autres-periode").textContent = e.periode === "annuel" ? "par an" : "par mois";
    if (e.etudiants || e.handicapes || e.parents || e.primesImposables || e.primesNonCotisables || e.avantagesNature || e.indemnitesNonImposables || e.tauxAccidentTravailPct != null || e.industrieManufacturiere || e.autresChargesPct || e.autresChargesMontant) $("plus").open = true;
    majCompteurs();
  }

  function majCompteurs(saute) {
    Object.keys(compteurs).forEach(function (k) {
      var o = $(k);
      if (!o) return;
      o.textContent = String(compteurs[k]);
      if (saute === k && !mouvementReduit.matches) { o.classList.remove("saute"); void o.offsetWidth; o.classList.add("saute"); }
      R.querySelectorAll('[data-cible="' + k + '"]').forEach(function (b) {
        var p = Number(b.getAttribute("data-pas"));
        b.disabled = p < 0 ? compteurs[k] <= MIN[k] : compteurs[k] >= MAX[k];
      });
    });
    $("ligne-enfants").hidden = !$("chef").checked;
    doc.querySelectorAll("#vue-salaire [data-seul-chef]").forEach(function (l) { l.hidden = !$("chef").checked; });
    var n = compteurs.salaires;
    $("aide-salaires").textContent = n === 12 ? "12 = sans 13ᵉ mois" : n === 13 ? "13 = avec un 13ᵉ mois" : "dont " + (n - 12) + " versements en plus";
    var sens = radio("sens"), periode = radio("periode");
    $("lib-montant").textContent = "Salaire " + (sens === "net" ? "net" : "brut") + (periode === "annuel" ? " par an" : " par mois");
  }

  /* ---------- Calcul ---------- */
  /* Année des salaires calculés : l'année en cours (taux de CSS de l'année). */
  var ANNEE = new Date().getFullYear();
  function entreeBrut(etat, r) {
    var e = E.versEntree(etat);
    e.annee = ANNEE;
    e.montant = r.periode === "annuel" ? r.annuel.salaireBase : r.annuel.salaireBase / r.entree.nombreSalaires;
    return e;
  }
  /* sansFiche : comparaison d'offres, à barèmes égaux (sans les lignes propres à l'employeur actuel). */
  function calculerEtat(etat, sansFiche) {
    if (sansFiche) etat = Object.assign({}, etat, { retenuesSociales: 0, gainsNets: 0, retenuesNettes: 0 });
    var entree = E.versEntree(etat);
    entree.annee = ANNEE;
    var inverse = null;
    if (etat.sens === "net") {
      inverse = C.calculerDepuisNet(entree, P);
      entree = entreeBrut(etat, inverse.resultat);
    }
    /* Impôt aligné sur la fiche : seulement pour le brut de la fiche (même brut mensuel au millime). */
    var ca = O.calculAligne(entree, sansFiche ? null : fiche.impot), av = ca.av;
    return { r: av.annee, m: av.moisType, v: av.versements, inverse: inverse, entree: ca.entree, etat: etat, aligne: ca.aligne };
  }

  /* ---------- Chiffres qui défilent ---------- */
  var chiffres = $("chiffres");
  function poserChiffres(entier, animer) {
    var colonnes = chiffres.children;
    var memeForme = colonnes.length === entier.length && Array.prototype.every.call(colonnes, function (col, i) {
      return (col.getAttribute("data-c") === "d") === /\d/.test(entier[i]);
    });
    if (!memeForme) {
      chiffres.textContent = "";
      for (var i = 0; i < entier.length; i++) {
        var col = doc.createElement("span");
        if (/\d/.test(entier[i])) {
          col.className = "chiffre";
          col.setAttribute("data-c", "d");
          var rouleau = doc.createElement("span");
          rouleau.className = "chiffre__rouleau";
          for (var n = 0; n <= 9; n++) { var s = doc.createElement("span"); s.textContent = String(n); rouleau.appendChild(s); }
          col.appendChild(rouleau);
        } else {
          col.className = "chiffre chiffre--fixe";
          col.setAttribute("data-c", "s");
          col.textContent = " ";
        }
        chiffres.appendChild(col);
      }
      animer = false;
    }
    Array.prototype.forEach.call(chiffres.children, function (col, i) {
      if (col.getAttribute("data-c") !== "d") return;
      var r = col.firstChild;
      r.style.transition = animer && !mouvementReduit.matches ? "transform 420ms cubic-bezier(.34,1.45,.64,1) " + ((entier.length - i) * 22) + "ms" : "none";
      r.style.transform = "translateY(" + (-Number(entier[i])) + "em)";
    });
  }

  /* ---------- Blocs de couleur ---------- */
  function poserBlocs(ids, parts, animer) {
    ids.forEach(function (id, i) {
      var b = $(id);
      var avant = Number(b.style.getPropertyValue("--g")) || 0;
      b.style.setProperty("--g", String(Math.max(parts[i], 0.0001)));
      var large = b.parentNode.clientWidth || 600;
      b.classList.toggle("etroit", parts[i] * large < 78);
      if (animer && Math.abs(avant - parts[i]) > 0.0005 && avant > 0) { b.classList.remove("flash"); void b.offsetWidth; b.classList.add("flash"); }
    });
  }

  /* ---------- Rendu ---------- */
  var dernier = null;
  var annonceTimer = null;

  function rendre(calc, etat, animer) {
    var r = calc.r, m = calc.m, v = calc.v, a = r.annuel, ma = m.annuel;
    var mensuel = r.periode === "mensuel";
    var n = v.nombre;
    var div = mensuel ? P.moisParAn : 1;
    var base = mensuel ? ma : a;
    var inverse = etat.sens === "net";
    var caisse = r.regime.caisse;

    var principal = inverse ? plafondMillime(mensuel ? a.salaireBase / n : a.salaireBase) : (mensuel ? v.netMensuel : a.netAPayer);
    var lib = inverse ? (mensuel ? "Brut à demander par mois" : "Brut à demander par an") : (mensuel ? (n > 12 ? "Net à payer, mois habituel" : "Net à payer par mois") : "Net à payer par an");
    $("resultat-lib").textContent = lib;
    var texte = dt3(principal);
    var virgule = texte.lastIndexOf(",");
    poserChiffres(texte.slice(0, virgule), animer);
    $("decimales").textContent = texte.slice(virgule);

    var brutPer = mensuel ? ma.brutTotal / 12 : a.brutTotal;
    if (inverse) $("resultat-sous").textContent = "pour toucher " + dt3(etat.montant) + " DT net" + (calc.inverse && calc.inverse.verifie ? " — vérifié au millime." : ".");
    else $("resultat-sous").textContent = "sur " + dt3(brutPer) + " DT brut" + (a.primesImposables + a.primesNonCotisables + a.avantagesNature > 0 ? ", primes et avantages compris" : "") + " · " + r.regime.libelle.toLowerCase() + " · " + n + " salaires par an.";

    var b = Math.max(base.brutTotal, 1e-9);
    var soc = base.retenuesSociales || 0;
    var parts = { cnss: (base.cotisations + soc) / b, irpp: base.irpp / b, css: base.css / b };
    parts.net = Math.max(0, 1 - parts.cnss - parts.irpp - parts.css);
    poserBlocs(["bloc-net", "bloc-cnss", "bloc-irpp", "bloc-css"], [parts.net, parts.cnss, parts.irpp, parts.css], animer);
    $("bloc-cnss-lib").textContent = caisse;
    $("leg-cnss-lib").textContent = "Retraite et santé (" + caisse + (soc > 0 ? " et complémentaires" : "") + ")";
    $("leg-net").textContent = dt3((base.brutTotal - base.cotisations - soc - base.irpp - base.css) / div) + " DT";
    $("leg-cnss").textContent = dt3((base.cotisations + soc) / div) + " DT";
    $("leg-irpp").textContent = dt3(base.irpp / div) + " DT";
    $("leg-css").textContent = dt3(base.css / div) + " DT";
    $("leg-net-pct").textContent = pct1(parts.net) + " du brut";
    $("leg-cnss-pct").textContent = pct(r.indicateurs.tauxCotisations) + " de cotisations";
    /* Le taux marginal est celui de l'année entière : l'impôt se calcule sur le revenu annuel cumulé (primes comprises). */
    $("leg-irpp-pct").textContent = base.irpp > 0 ? "taux marginal " + pct(r.indicateurs.tauxMarginalIrpp) : "aucun impôt";
    $("leg-css-pct").textContent = m.indicateurs.cssDispense ? "dispensé (petit revenu)" : pct(m.tauxCss) + " du revenu imposable";

    var sup = $("supplement");
    if (mensuel && v.supplementaires > 0) {
      sup.hidden = false;
      /* Mois habituel : impôt calculé comme si l'année comptait 12 salaires. Mois de prime : le supplément d'impôt
         de l'année entière (barème sur le revenu annuel cumulé), réparti sur les versements supplémentaires. */
      var impotMois = (ma.irpp + ma.css) / 12, impotSupp = (a.irpp + a.css - ma.irpp - ma.css) / v.supplementaires;
      sup.innerHTML = "En plus, <strong>" + v.supplementaires + " × " + dt3(v.netSupplementaire) + " DT net</strong> " +
        (v.supplementaires === 1 ? "pour votre 13ᵉ mois" : "pour vos versements supplémentaires") + ", soit <strong>" + dt3(a.netAPayer) + " DT net</strong> sur l'année. " +
        "Ces mois-là, l'impôt est plus élevé : <strong>" + dt3(impotSupp) + " DT</strong> par versement (taux marginal " + pct(r.indicateurs.tauxMarginalIrpp) + "), contre " + dt3(impotMois) + " DT un mois habituel. " +
        "Sur l'année, l'impôt total (" + dt3(a.irpp + a.css) + " DT) est calculé sur le revenu annuel cumulé.";
    } else sup.hidden = true;

    /* Autres lignes de la fiche de paie (profil) : ce qu'elles changent au net du mois. */
    var fp = $("fiche-salaire"), morceaux = [];
    if (fp) {
      if (ma.retenuesSociales > 0) morceaux.push("retenues en plus de la " + caisse + " <strong>−" + dt3(ma.retenuesSociales / 12) + " DT</strong> (elles baissent l'impôt)");
      if (ma.gainsNets > 0) morceaux.push("versements non imposables <strong>+" + dt3(ma.gainsNets / 12) + " DT</strong>");
      if (ma.retenuesNettes > 0) morceaux.push("retenues sur le net <strong>−" + dt3(ma.retenuesNettes / 12) + " DT</strong>");
      if (calc.aligne) morceaux.push("impôt aligné sur votre fiche <strong>" + signe(calc.aligne.ecart) + " DT</strong> (Orbite calcule " + dt3(calc.aligne.irppOrbite + calc.aligne.cssOrbite) + " DT d'IRPP et de CSS, votre fiche " + dt3(calc.aligne.irpp + calc.aligne.css) + " DT)");
      fp.hidden = !(mensuel && morceaux.length);
      if (!fp.hidden) fp.innerHTML = "Comme sur votre fiche de paie : " + morceaux.join(", ") + ". <a href=\"#profil?section=salaire\">Modifier ces lignes</a>";
    }

    var alertes = [];
    if (r.indicateurs.enfantsIgnores > 0) alertes.push("Seuls les 4 premiers enfants ouvrent droit à la déduction (hors enfants handicapés).");
    if (!inverse && mensuel && a.salaireBase / n > 0 && a.salaireBase / n < P.reperes.smigMensuel40h) alertes.push("Ce salaire de base est inférieur au SMIG (" + dt3(P.reperes.smigMensuel40h) + " DT pour 40 h, " + dt3(P.reperes.smigMensuel48h) + " DT pour 48 h).");
    if (inverse && calc.inverse && !calc.inverse.verifie) alertes.push("Ce net n'est pas atteignable exactement ; le brut affiché donne le net le plus proche.");
    $("alerte").hidden = !alertes.length;
    $("alerte").textContent = alertes.join(" ");

    clearTimeout(annonceTimer);
    annonceTimer = setTimeout(function () { $("montant-lu").textContent = lib + " : " + texte + " dinars."; }, 600);

    /* Sur 100 dinars : toujours sur l'année réelle (tous les salaires et primes), car l'impôt dépend du revenu annuel cumulé. */
    var ba = Math.max(a.brutTotal, 1e-9);
    var partsAn = { cnss: a.cotisations / ba, irpp: a.irpp / ba, css: a.css / ba };
    partsAn.net = Math.max(0, 1 - partsAn.cnss - partsAn.irpp - partsAn.css);
    rendreCent(partsAn, n);
    rendreHausse(calc, etat);
    rendreEmployeur(r, m, n, mensuel, animer);
    rendreOffres(calc, etat);
    rendreDetail(calc);
    rendreCourbe(calc);
    dernier = { calc: calc, etat: etat };
  }

  /* ---------- Sur 100 dinars ---------- */
  var grille = $("grille-cent");
  for (var gi = 0; gi < 100; gi++) grille.appendChild(doc.createElement("span"));
  function rendreCent(parts, n) {
    var nb = { net: Math.round(parts.net * 100), cnss: Math.round(parts.cnss * 100), irpp: Math.round(parts.irpp * 100) };
    nb.css = Math.max(0, 100 - nb.net - nb.cnss - nb.irpp);
    var ordre = [].concat(Array(nb.net).fill("net"), Array(nb.cnss).fill("cnss"), Array(nb.irpp).fill("irpp"), Array(nb.css).fill("css"));
    Array.prototype.forEach.call(grille.children, function (c, i) { c.setAttribute("data-p", ordre[i] || ""); });
    function b2(k) { return '<b class="t-' + k + '">' + nbsp(f2.format(parts[k] * 100)) + " DT</b>"; }
    $("cent").innerHTML = (n > 12 ? "Sur l'année, vos " + n + " salaires compris : " : "Sur l'année : ") + b2("net") + " restent pour vous, " + b2("cnss") + " financent votre retraite et votre santé, " +
      b2("irpp") + " partent en impôt et " + b2("css") + " en contribution de solidarité. Chaque carré vaut 1 dinar.";
  }

  /* ---------- Augmentation ---------- */
  /* Hausse en DT brut, en % du salaire brut (le pourcentage s'applique toujours au brut) ou en DT net. */
  var BORNES = { brut: [0, 5000, 10], pourcent: [0, 50, 0.5], net: [0, 3500, 10] };
  var modeHausse = "brut";
  var hausseCible = null;
  function majCurseur() {
    var c = $("hausse");
    var mensuel = radio("periode") === "mensuel";
    var bornes = BORNES[modeHausse];
    var facteur = modeHausse === "pourcent" || mensuel ? 1 : 12;
    c.min = String(bornes[0]); c.max = String(bornes[1] * facteur); c.step = String(bornes[2] * facteur);
    if (hausseCible !== null) { c.value = String(hausseCible); hausseCible = null; }
    if (Number(c.value) > Number(c.max)) c.value = c.max;
    c.style.setProperty("--p", ((Number(c.value) - Number(c.min)) / (Number(c.max) - Number(c.min)) * 100) + "%");
    var val = Number(c.value);
    $("hausse-val").textContent = "+" + (modeHausse === "pourcent" ? nbsp(fPct.format(val)) + " % du brut" : dt0(val) + " DT " + (modeHausse === "net" ? "net" : "brut"));
  }
  var dernierAug = null;
  function rendreHausse(calc) {
    majCurseur();
    var mensuel = calc.r.periode === "mensuel";
    var per = mensuel ? " par mois" : " par an";
    var val = Number($("hausse").value);
    var aug = C.simulerAugmentation(calc.entree, P, { mode: modeHausse, valeur: val });
    dernierAug = aug;
    var f = aug.avant.entree.facteur;
    var netAvant = aug.avant.annuel.netAPayer / f, netApres = aug.apres.annuel.netAPayer / f;
    var maxi = Math.max(netApres, netAvant, 1);
    $("aa-avant").style.setProperty("--s", String(netAvant / maxi));
    $("aa-apres").style.setProperty("--s", String(netApres / maxi));
    $("aa-avant-val").textContent = dt3(netAvant) + " DT";
    $("aa-apres-val").textContent = dt3(netApres) + " DT";
    var html;
    if (!(val > 0)) html = "Choisissez une hausse pour voir son effet réel sur votre net.";
    else if (modeHausse === "net") html = "Pour gagner <b class=\"hausse\">" + signe(aug.hausseNet) + " DT net</b>" + per + ", demandez <b>" + signe(aug.hausseBrut) + " DT brut</b>. Votre employeur paiera <b>" + signe(aug.hausseCout) + " DT</b> de plus.";
    else html = "Vous gagnez <b class=\"hausse\">" + signe(aug.hausseNet) + " DT net</b>" + per + " : vous gardez <b>" + Math.round(aug.partNetDeLaHausseBrute * 100) + " %</b> du brut ajouté. Pour l'employeur, la hausse coûte <b>" + signe(aug.hausseCout) + " DT</b>.";
    $("verdict-hausse").innerHTML = html;
    $("hausse-annee").textContent = val > 0 && mensuel ? "Sur l'année (" + aug.nombreSalaires + " salaires) : " + signe(aug.hausseNetAnnuelle) + " DT net, " + signe(aug.hausseCoutAnnuel) + " DT de coût employeur." : "";
    $("hausse-vers-offre").disabled = !(aug.hausseBrut > 0.0005);
    rendreTranches(calc, val);
  }

  /* ---------- Tranche d'impôt avant / après la hausse ---------- */
  function rendreTranches(calc, val) {
    var t = O.augmentation(calc.etat, modeHausse, val);
    var bareme = P.irpp.bareme;
    var echelle = Math.max(t.revenuImposableApres * 1.3, (t.trancheAvant.a || t.trancheAvant.de) * 1.15, 12000);
    var piste = $("tranches-piste");
    piste.textContent = "";
    bareme.forEach(function (b, i) {
      if (b.de >= echelle) return;
      var fin = Math.min(bareme[i + 1] ? bareme[i + 1].de : echelle, echelle);
      var seg = doc.createElement("span");
      seg.className = "tranche" + (i === t.trancheApres.index ? " tranche--apres" : "") + (i === t.trancheAvant.index ? " tranche--avant" : "");
      seg.style.setProperty("--g", String(fin - b.de));
      var lib = doc.createElement("b");
      lib.textContent = nbsp(fPct.format(b.taux * 100)) + " %";
      seg.appendChild(lib);
      piste.appendChild(seg);
    });
    $("repere-avant").style.setProperty("--x", String(Math.min(1, t.revenuImposableAvant / echelle)));
    $("repere-apres").style.setProperty("--x", String(Math.min(1, t.revenuImposableApres / echelle)));
    $("repere-apres").hidden = !(val > 0);
    var unite = calc.r.periode === "mensuel" ? " DT brut par mois" : " DT brut par an";
    var tx = function (x) { return nbsp(fPct.format(x * 100)) + " %"; };
    var html;
    if (!(val > 0)) {
      html = "Votre revenu imposable de <b>" + dt0(t.revenuImposableAvant) + " DT par an</b> se situe dans la tranche à <b>" + tx(t.trancheAvant.taux) + "</b>" +
        (t.margeAvantTranche !== null ? ". Vous pouvez gagner jusqu'à <b>" + dt0(t.margeAvantTranche) + unite + "</b> de plus sans changer de tranche." : ", la plus haute du barème.");
    } else if (t.changeTranche) {
      html = "<b class=\"alerte\">Vous changez de tranche</b> : de " + tx(t.trancheAvant.taux) + " à <b>" + tx(t.trancheApres.taux) + "</b>. Pas d'inquiétude : seuls les <b>" +
        dt0(t.partAuNouveauTaux) + " DT</b> de revenu annuel au-dessus de " + dt0(t.trancheApres.de) + " DT sont taxés à " + tx(t.trancheApres.taux) +
        " ; le reste de votre salaire garde ses taux actuels. Votre impôt annuel passe de " + dt0(t.irppAvant) + " à " + dt0(t.irppApres) + " DT.";
    } else {
      html = "<b class=\"hausse\">Vous restez dans la tranche à " + tx(t.trancheAvant.taux) + "</b>. Votre impôt annuel passe de " + dt0(t.irppAvant) + " à " + dt0(t.irppApres) + " DT" +
        (t.margeAvantTranche !== null ? ", et la tranche suivante (" + tx(t.trancheAvant.tauxSuivant) + ") commence au-delà d'une hausse de " + dt0(t.margeAvantTranche) + unite + "." : ".");
    }
    $("verdict-tranche").innerHTML = html;
  }

  /* ---------- Employeur ---------- */
  function rendreEmployeur(r, m, n, mensuel, animer) {
    /* Répartition sur l'année réelle ; en affichage mensuel, le total est celui d'une fiche de paie habituelle. */
    var rep = C.repartitionCoutEmployeur(r);
    var coutAn = r.annuel.coutEmployeur, coutMois = m.annuel.coutEmployeur / 12;
    $("cout-total").textContent = dt3(mensuel ? coutMois : coutAn);
    $("cout-lib").textContent = "DT " + (mensuel ? "pour un mois habituel" : "par an") + ", charges patronales comprises";
    $("cout-annee").textContent = mensuel
      ? "Sur l'année (" + n + " salaires) : " + dt3(coutAn) + " DT, soit " + dt3(coutAn / 12) + " DT en moyenne par mois. Charges patronales : " + dt3(r.annuel.chargesPatronales) + " DT par an."
      : "Charges patronales : " + dt3(r.annuel.chargesPatronales) + " DT par an, soit " + dt3(coutAn / 12) + " DT en moyenne par mois.";
    $("emp-caisse-lib").textContent = rep.caisse.dontComplementaire > 0 ? "Pour la " + r.regime.caisse + " et la protection complémentaire" : "Pour la " + r.regime.caisse;
    poserBlocs(["emp-salarie", "emp-caisse", "emp-etat"], [rep.salarie.part, rep.caisse.part, rep.etat.part], animer);
    ["salarie", "caisse", "etat"].forEach(function (k) {
      $("emp-" + k + "-val").textContent = dt3(rep[k].montant) + " DT par an";
      $("emp-" + k + "-pct").textContent = nbsp(f2.format(rep[k].part)) + " DT par dinar dépensé";
    });
  }

  /* ---------- Deux offres ---------- */
  var offreBTouchee = false;
  function etatB(etat) {
    var b = JSON.parse(JSON.stringify(etat));
    b.sens = "brut";
    b.periode = "mensuel";
    b.montant = lireMontant($("b-montant").value).valeur;
    b.secteur = radio("b-secteur");
    b.nombreSalaires = compteurs.bSalaires;
    return b;
  }
  function remplirOffre(cle, c, maxi) {
    var a = c.r.annuel;
    $("offre-" + cle + "-net").innerHTML = dt3(c.v.netMensuel) + " <small>DT net / mois</small>";
    $("offre-" + cle + "-barre").style.setProperty("--s", String(c.v.netMensuel / maxi));
    $("offre-" + cle + "-dl").innerHTML = [
      ["Brut par mois", dt3(c.v.brutMensuel) + " DT"],
      ["Net sur l'année", dt3(a.netAPayer) + " DT"],
      ["Coût employeur / an", dt3(a.coutEmployeur) + " DT"],
      ["Prélèvements", pct(c.r.indicateurs.tauxPrelevementGlobal)]
    ].map(function (l) { return "<div><dt>" + l[0] + "</dt><dd>" + l[1] + "</dd></div>"; }).join("");
  }
  function rendreOffres(calc, etat) {
    var aBrut = JSON.parse(JSON.stringify(etat));
    aBrut.sens = "brut"; aBrut.periode = "mensuel";
    aBrut.montant = calc.r.annuel.salaireBase / calc.v.nombre;
    var cA = calculerEtat(aBrut, true);
    var bm = lireMontant($("b-montant").value);
    var ok = bm.valide && !bm.vide && bm.valeur > 0;
    $("b-montant").setAttribute("aria-invalid", ok ? "false" : "true");
    if (!ok) { remplirOffre("a", cA, cA.v.netMensuel); $("offre-b-net").textContent = "—"; $("offre-b-dl").textContent = ""; $("ecart").textContent = "Saisissez le salaire brut de l'autre offre."; return; }
    var cB = calculerEtat(etatB(etat), true);
    var maxi = Math.max(cA.v.netMensuel, cB.v.netMensuel, 1);
    remplirOffre("a", cA, maxi);
    remplirOffre("b", cB, maxi);
    var d = cB.v.netMensuel - cA.v.netMensuel;
    var dAn = cB.r.annuel.netAPayer - cA.r.annuel.netAPayer;
    $("ecart").innerHTML = Math.abs(d) < 0.0005 ? "Les deux offres donnent le même net." :
      "L'autre offre vous apporte <b class=\"" + (d > 0 ? "hausse" : "baisse") + "\">" + signe(d) + " DT net par mois</b>, soit <b>" + signe(dAn) + " DT</b> sur l'année.";
  }

  /* ---------- Détail ligne par ligne ---------- */
  function rendreDetail(calc) {
    var r = calc.r, m = calc.m, a = r.annuel, mensuel = r.periode === "mensuel";
    var ma = mensuel ? m.annuel : a;
    var div = mensuel ? 12 : 1;
    var libMois = calc.v.nombre > 12 ? "Mois habituel" : "Par mois";
    $("col-periode").textContent = mensuel ? libMois : "—";
    $("detail-legende").textContent = mensuel && calc.v.nombre > 12 ? "Mois habituel (retenue mensuelle) et année complète avec " + calc.v.nombre + " salaires." : "Montants en dinars.";
    var lignes = [];
    function L(lib, cle, opts) {
      var o = opts || {};
      var vm = typeof cle === "function" ? cle(ma) / div : ma[cle] / div;
      var va = typeof cle === "function" ? cle(a) : a[cle];
      if (o.siNonNul && Math.abs(va) < 0.0005) return;
      lignes.push({ lib: lib, vm: vm, va: va, classe: o.classe || "" });
    }
    L("Salaire de base", "salaireBase");
    L("Primes imposables", "primesImposables", { siNonNul: true });
    L("Primes non cotisables", "primesNonCotisables", { siNonNul: true });
    L("Avantages en nature", "avantagesNature", { siNonNul: true });
    L("Salaire brut total", "brutTotal", { classe: "cle" });
    a.cotisationsLignes.forEach(function (l, i) {
      L(l.libelle + " (" + pct(l.taux) + ")", function (x) { return x.cotisationsLignes[i].montant; }, { classe: "moins sous" });
    });
    L("Cotisations " + r.regime.caisse, "cotisations", { classe: "moins" });
    /* Autres lignes de la fiche : détail ligne par ligne (12 mois par an), puis total. */
    function lignesFiche(liste, classe) {
      (liste || []).forEach(function (l) { if (l.montant > 0) lignes.push({ lib: esc(l.libelle || "Ligne de la fiche"), vm: l.montant, va: l.montant * 12, classe: classe }); });
    }
    if (a.retenuesSociales > 0) {
      lignesFiche(fiche.lignes.sociales, "moins sous");
      L("Retenues en plus de la " + r.regime.caisse + " (déduites de l'impôt)", "retenuesSociales", { classe: "moins" });
    }
    L("Frais professionnels (10 %" + (r.indicateurs.fraisPlafonnes ? ", plafonnés" : "") + ")", "fraisProfessionnels", { classe: "moins" });
    a.deductionsLignes.forEach(function (l, i) {
      L("Déduction : " + l.libelle + (l.nombre > 1 ? " × " + l.nombre : ""), function (x) { return x.deductionsLignes[i] ? x.deductionsLignes[i].montant : 0; }, { classe: "moins sous" });
    });
    L("Revenu imposable", "revenuImposable", { classe: "cle" });
    a.irppTranches.forEach(function (t, i) {
      if (!(t.impot > 0)) return;
      L("Tranche " + dt0(t.de) + (t.a ? " à " + dt0(t.a) : " et plus") + " DT à " + pct(t.taux), function (x) { return x.irppTranches[i].impot; }, { classe: "sous" });
    });
    L("Impôt sur le revenu (IRPP)", "irpp", { classe: "moins" });
    L("Contribution sociale de solidarité (CSS)", "css", { classe: "moins" });
    if (calc.aligne) L("Écart avec l'impôt retenu sur votre fiche (IRPP " + dt3(calc.aligne.irpp) + " et CSS " + dt3(calc.aligne.css) + " DT par mois)", "ajustementImpot", { classe: calc.aligne.ecart >= 0 ? "" : "moins" });
    L("Avantages en nature (déjà perçus)", "avantagesNature", { classe: "moins", siNonNul: true });
    L("Indemnités non imposables", "indemnitesNonImposables", { siNonNul: true });
    if (a.gainsNets > 0) { lignesFiche(fiche.lignes.gains, "sous"); L("Versements non imposables de la fiche", "gainsNets"); }
    if (a.retenuesNettes > 0) { lignesFiche(fiche.lignes.nettes, "moins sous"); L("Retenues sur le net", "retenuesNettes", { classe: "moins" }); }
    L("Net à payer", "netAPayer", { classe: "cle" });
    a.chargesPatronalesLignes.forEach(function (l, i) {
      L("Employeur : " + l.libelle + " (" + pct(l.taux) + ")", function (x) { return x.chargesPatronalesLignes[i].montant; }, { classe: "sous" });
    });
    L("Coût total pour l'employeur", "coutEmployeur", { classe: "cle" });
    $("tableau-detail").tBodies[0].innerHTML = lignes.map(function (l) {
      return '<tr class="' + l.classe + '"><td>' + l.lib + '</td><td class="v" data-lib="' + (mensuel ? libMois : "") + '">' + (mensuel ? dt3(l.vm) : "—") + '</td><td class="v" data-lib="Par an">' + dt3(l.va) + "</td></tr>";
    }).join("");
  }

  /* ---------- Courbe net = f(brut) : moteur commun des graphiques ---------- */
  var courbe = { points: [], actuel: null };
  function rendreCourbe(calc) {
    var mensuel = calc.r.periode === "mensuel";
    var entree = JSON.parse(JSON.stringify(calc.entree));
    if (mensuel) entree.nombreSalaires = P.versements.minimum;
    var actuel = entree.montant, zone = $("courbe");
    var etroit = (zone.clientWidth || 640) < 560;
    var cible = Math.max(actuel * 2.5, mensuel ? 3000 : 36000), pas = window.OrbiteGraphe.graduations(0, cible, etroit ? 4 : 5);
    var xmax = pas[pas.length - 1];
    var pts = C.courbeNetBrut(entree, P, { min: 0, max: xmax, points: etroit ? 91 : 121 });
    /* Le point de la situation est calculé exactement, puis inséré dans l'échantillon. */
    var exact = C.courbeNetBrut(entree, P, { min: actuel, max: actuel + 1e-6, points: 2 })[0];
    var plus = 0;
    while (plus < pts.length && pts[plus].brut < actuel) plus++;
    pts.splice(plus, 0, exact);
    courbe.points = pts; courbe.actuel = exact;
    var per = mensuel ? "par mois" : "par an";
    window.OrbiteGraphe.lignes(zone, {
      titre: "Votre net selon le salaire de base", resume: "Net " + per + " pour chaque salaire de base " + per + " de 0 à " + dt0(xmax) + " DT ; votre situation : " + dt3(exact.brut) + " DT de base, " + dt3(exact.net) + " DT net.",
      series: [{ nom: "Net", c: 3, aire: true, pts: pts.map(function (p) { return [p.brut, p.net]; }) }, { nom: "Base = net (sans retenue)", c: "n", tirets: true, pts: [[0, 0], [xmax, xmax]] }],
      xmin: 0, xmax: xmax, ymin: 0, ymax: xmax, hauteur: etroit ? 260 : 300, curseurX: exact.brut,
      marqueurs: [{ x: exact.brut, y: exact.net, c: 3, lib: "Votre situation : " + dt3(exact.brut) + " DT de base, " + dt3(exact.net) + " DT net" }],
      fmtX: dt0, fmtY: dt0, fmtV: function (v) { return dt0(v) + " DT"; }, titreX: function (x) { return "Salaire de base " + dt0(x) + " DT " + per; },
      tableau: { entete: "Salaire de base", pas: Math.ceil(pts.length / 12) },
      /* La phrase sous la courbe suit le survol et le clavier, puis revient à votre situation. */
      surSurvol: function (x) {
        if (x == null) { lireCourbe(courbe.actuel, true); return; }
        var best = courbe.points[0];
        courbe.points.forEach(function (p) { if (Math.abs(p.brut - x) < Math.abs(best.brut - x)) best = p; });
        lireCourbe(best, false);
      }
    });
    lireCourbe(exact, true);
  }
  function lireCourbe(p, actuel) {
    if (!p) return;
    var per = radio("periode") === "mensuel" ? "par mois" : "par an";
    $("courbe-info").innerHTML = (actuel ? "Votre situation : " : "Pour ") + "<b>" + dt3(p.brut) + " DT</b> de salaire de base " + per + ", <b>" + dt3(p.net) + " DT</b> net. Taux marginal d'impôt : " + pct(p.tauxMarginal) + ".";
  }

  /* ---------- Apparitions au défilement (une fois) ---------- */
  if ("IntersectionObserver" in window && !mouvementReduit.matches) {
    grille.classList.add("attente");
    var obs = new IntersectionObserver(function (entrees) {
      entrees.forEach(function (en) {
        if (!en.isIntersecting) return;
        var s = en.target;
        s.classList.add("revelee");
        obs.unobserve(s);
        if (s.id === "section-cent") {
          Array.prototype.forEach.call(grille.children, function (c, i) { c.style.transitionDelay = (i * 7) + "ms"; });
          requestAnimationFrame(function () { grille.classList.remove("attente"); });
          setTimeout(function () { Array.prototype.forEach.call(grille.children, function (c) { c.style.transitionDelay = ""; }); }, 1400);
        }
      });
    }, { threshold: 0.18 });
    R.querySelectorAll(".section").forEach(function (s) { s.classList.add("a-reveler"); obs.observe(s); });
  }

  /* ---------- Cycle de calcul ---------- */
  var adresseTimer = null;
  function requete() {
    var a = lireEtat();
    return E.encoder(a, offreBTouchee ? etatB(a) : null);
  }
  function majAdresse() {
    clearTimeout(adresseTimer);
    adresseTimer = setTimeout(function () { if (window.Orbite) window.Orbite.modifie("salaire"); }, 400);
  }
  function calculer(animer) {
    var etat = lireEtat();
    var lu = lireMontant($("montant").value);
    var champ = $("montant"), err = $("erreur-montant");
    if (!lu.valide || lu.vide || lu.valeur <= 0) {
      champ.setAttribute("aria-invalid", "true");
      err.textContent = lu.vide ? "Indiquez un montant pour lancer le calcul." : "Montant non reconnu : écrivez un nombre, par exemple 2 500 ou 2 500,750.";
      err.hidden = false;
      $("resultat").setAttribute("data-etat", "invalide");
      return;
    }
    champ.setAttribute("aria-invalid", "false");
    err.hidden = true;
    $("resultat").removeAttribute("data-etat");
    rendre(calculerEtat(etat), etat, animer);
    majAdresse();
  }

  var frappe = null;
  $("montant").addEventListener("input", function () { clearTimeout(frappe); frappe = setTimeout(function () { calculer(false); }, 120); });
  $("montant").addEventListener("blur", function () {
    var lu = lireMontant(this.value);
    if (lu.valide && !lu.vide) this.value = nbsp(fSaisie.format(lu.valeur));
  });
  ["primes", "non-cotisables", "avantages", "indemnites", "taux-at", "autres-dt"].forEach(function (id) {
    $(id).addEventListener("input", function () { clearTimeout(frappe); frappe = setTimeout(function () { calculer(false); }, 160); });
  });
  $("industrie").addEventListener("change", function () { calculer(true); });
  $("chef").addEventListener("change", function () { majCompteurs(); calculer(true); });
  R.querySelectorAll('input[name="secteur"]').forEach(function (r) { r.addEventListener("change", function () { calculer(true); }); });

  /* Changer de sens : le résultat devient le nouveau point de départ */
  R.querySelectorAll('input[name="sens"]').forEach(function (r) {
    r.addEventListener("change", function () {
      if (dernier) {
        var c = dernier.calc, mensuel = c.r.periode === "mensuel";
        var v = this.value === "net" ? C.arrondiMillime(mensuel ? c.v.netMensuel : c.r.annuel.netAPayer) : plafondMillime(mensuel ? c.r.annuel.salaireBase / c.v.nombre : c.r.annuel.salaireBase);
        $("montant").value = nbsp(fSaisie.format(v));
      }
      majCompteurs();
      calculer(true);
    });
  });
  /* Changer de période : convertir les montants, et le net à partir du vrai net annuel */
  R.querySelectorAll('input[name="periode"]').forEach(function (r) {
    r.addEventListener("change", function () {
      var vers = this.value;
      hausseCible = modeHausse === "pourcent" ? 5 : 200 * (vers === "annuel" ? 12 : 1);
      if (dernier) {
        var c = dernier.calc, montant;
        if (dernier.etat.sens === "net") montant = vers === "annuel" ? c.r.annuel.netAPayer : c.v.netMensuel;
        else montant = plafondMillime(vers === "annuel" ? c.r.annuel.salaireBase : c.r.annuel.salaireBase / c.v.nombre);
        $("montant").value = nbsp(fSaisie.format(C.arrondiMillime(montant)));
        ["primes", "non-cotisables", "avantages", "indemnites", "autres-dt"].forEach(function (id) {
          var x = lireMontant($(id).value);
          if (x.valide && !x.vide && x.valeur > 0) $(id).value = nbsp(fSaisie.format(C.arrondiMillime(x.valeur * (vers === "annuel" ? 12 : 1 / 12))));
        });
        $("autres-periode").textContent = vers === "annuel" ? "par an" : "par mois";
      }
      majCompteurs();
      calculer(true);
    });
  });

  R.addEventListener("click", function (e) {
    var b = e.target.closest("[data-pas]");
    if (!b || b.disabled) return;
    var k = b.getAttribute("data-cible");
    compteurs[k] = Math.max(MIN[k], Math.min(MAX[k], compteurs[k] + Number(b.getAttribute("data-pas"))));
    majCompteurs(k);
    if (k === "bSalaires") { offreBTouchee = true; if (dernier) { rendreOffres(dernier.calc, dernier.etat); majAdresse(); } }
    else calculer(true);
  });
  form.addEventListener("submit", function (e) { e.preventDefault(); });

  /* Augmentation */
  R.querySelectorAll('input[name="mode-hausse"]').forEach(function (r) {
    r.addEventListener("change", function () {
      modeHausse = this.value;
      hausseCible = modeHausse === "pourcent" ? 5 : 200 * (radio("periode") === "annuel" ? 12 : 1);
      if (dernier) rendreHausse(dernier.calc);
    });
  });
  $("hausse").addEventListener("input", function () { if (dernier) rendreHausse(dernier.calc); });
  $("hausse-vers-offre").addEventListener("click", function () {
    if (!dernierAug || !dernier) return;
    var c = dernier.calc;
    var mensuel = c.r.periode === "mensuel";
    var brutApres = dernierAug.salaireBaseApres / (mensuel ? 1 : 12);
    $("b-montant").value = nbsp(fSaisie.format(C.arrondiMillime(brutApres)));
    cocher("b-secteur", dernier.etat.secteur);
    compteurs.bSalaires = c.v.nombre;
    majCompteurs();
    placerToutes(false);
    offreBTouchee = true;
    rendreOffres(c, dernier.etat);
    majAdresse();
    $("section-offres").scrollIntoView({ behavior: mouvementReduit.matches ? "auto" : "smooth", block: "start" });
    window.Orbite.toast("L'offre augmentée est prête à comparer.");
  });

  /* Offre B */
  $("b-montant").addEventListener("input", function () { offreBTouchee = true; if (dernier) { rendreOffres(dernier.calc, dernier.etat); majAdresse(); } });
  R.querySelectorAll('input[name="b-secteur"]').forEach(function (r) { r.addEventListener("change", function () { offreBTouchee = true; if (dernier) { rendreOffres(dernier.calc, dernier.etat); majAdresse(); } }); });


  /* ---------- Partage et impression ---------- */
  function lienPartage() {
    return "https://mohamed-ja.github.io/portail-rh/calculateur-salaire/?" + requete();
  }
  function basculerLibelle(texte) {
    var b = $("partager"), l = $("partager-lib");
    b.classList.add("bascule-lib");
    setTimeout(function () { l.textContent = texte; b.classList.remove("bascule-lib"); }, 160);
    setTimeout(function () { b.classList.add("bascule-lib"); setTimeout(function () { l.textContent = "Partager"; b.classList.remove("bascule-lib"); }, 160); }, 2400);
  }
  $("partager").addEventListener("click", function () {
    /* Lot 2 : fenêtre de partage commune (page publique préremplie, QR code, WhatsApp, e-mail). */
    if (window.OrbitePartage) { window.OrbitePartage.ouvrir("salaire"); return; }
    var lien = lienPartage();
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      navigator.share({ title: doc.title, text: "Mon calcul de salaire net (Tunisie)", url: lien }).catch(function () {});
      return;
    }
    var copie = navigator.clipboard && window.isSecureContext ? navigator.clipboard.writeText(lien) : Promise.reject();
    copie.then(function () { basculerLibelle("Lien copié"); }, function () { window.prompt("Copiez ce lien :", lien); });
  });
  $("imprimer").addEventListener("click", function () { window.print(); });

  /* ---------- Méthode et sources ---------- */
  (function remplirSources() {
    var vues = {}, items = [];
    (function parcourir(o) {
      if (!o || typeof o !== "object") return;
      if (Array.isArray(o)) { o.forEach(parcourir); return; }
      if (o.source && (o.libelle || o.taux != null) && !vues[o.source]) { vues[o.source] = 1; items.push([o.libelle || "", o.source]); }
      Object.keys(o).forEach(function (k) { if (k !== "source") parcourir(o[k]); });
    })(P);
    if (P.reperes && P.reperes.smigSource) items.push(["SMIG " + P.annee, P.reperes.smigSource]);
    var ul = $("sources");
    items.forEach(function (it) {
      var li = doc.createElement("li");
      if (it[0]) { var b = doc.createElement("b"); b.textContent = it[0] + " : "; li.appendChild(b); }
      li.appendChild(doc.createTextNode(it[1]));
      ul.appendChild(li);
    });
  })();

  /* ---------- Application : état et résumé pour l'enregistrement ---------- */
  window.ModuleSalaire = {
    outil: "salaire",
    etat: function () { return requete(); },
    /* Partage (Lot 2) : brut du mois et secteur ; la situation de famille seulement si la personne la joint. */
    pourPartage: function (options) {
      var L = window.PartageLien;
      if (!L || !dernier) return { erreur: "Indiquez un salaire avant de le partager." };
      var c = dernier.calc, e = dernier.etat, non = [];
      if (e.primesImposables > 0 || e.primesNonCotisables > 0) non.push("les primes");
      if (e.avantagesNature > 0) non.push("les avantages en nature");
      if (e.indemnitesNonImposables > 0) non.push("les indemnités");
      if (e.nombreSalaires > 12) non.push("les salaires en plus des 12 mois");
      if (options && options.famille && (e.etudiants > 0 || e.handicapes > 0 || e.parents > 0)) non.push("les étudiants, personnes handicapées et parents à charge");
      return L.depuisSalaire({ brut: c.v.brutMensuel, secteur: e.secteur, chef: e.chefDeFamille, enfants: e.enfants, nonRepris: non }, options);
    },
    resume: function () {
      if (!dernier) return null;
      var c = dernier.calc, etat = dernier.etat, a = c.r.annuel, n = c.v.nombre, mensuel = c.r.periode === "mensuel";
      var net = mensuel ? c.v.netMensuel : a.netAPayer;
      var famille = etat.chefDeFamille ? "chef de famille" + (etat.enfants ? ", " + etat.enfants + " enfant" + (etat.enfants > 1 ? "s" : "") : "") : "célibataire";
      return {
        principal: { libelle: mensuel ? (n > 12 ? "Net du mois habituel" : "Net à payer mensuel") : "Net à payer annuel", valeur: C.arrondiMillime(net), unite: "DT" },
        secondaires: [
          { libelle: mensuel ? "Brut" : "Brut annuel", valeur: C.arrondiMillime(mensuel ? a.salaireBase / n : a.salaireBase), unite: "DT" },
          { libelle: "Coût employeur / an", valeur: Math.round(a.coutEmployeur), unite: "DT" },
          { libelle: "Prélèvements", valeur: Math.round(c.r.indicateurs.tauxPrelevementGlobal * 10000) / 100, unite: "%" }
        ],
        ligne: c.r.regime.libelle + " · " + c.r.regime.caisse + " · " + n + " salaires · " + famille
      };
    },
    nomParDefaut: function () {
      var etat = lireEtat();
      return "Salaire " + dt0(etat.montant || 0) + " DT " + (etat.sens === "net" ? "net" : "brut") +
        (etat.periode === "annuel" ? " / an" : "") + " · " + (etat.secteur === "public" ? "public" : "privé");
    },
    charger: function (texte) {
      var d = E.decoder(texte);
      if (!d.a) return false;
      appliquerEtat(d.a);
      if (d.b) appliquerOffreB(d.b);
      placerToutes(false);
      calculer(true);
      return true;
    },
    /* Point de départ : le profil de l'utilisateur (salaire, famille, primes). */
    depuisProfil: function (profil) {
      var pn = O.normaliser(profil);
      fiche = { lignes: O.lignesAuMois(pn), impot: pn.activite === "retraite" ? null : pn.impotFiche };
      var e = O.etatSalaire(pn);
      e.tauxAccidentTravailPct = null;
      e.industrieManufacturiere = false;
      appliquerEtat(e);
      offreBTouchee = false;
      placerToutes(false);
      calculer(false);
    },
    /* Valeurs actuelles du module, au format du profil (pour « Mettre à jour mon profil »). */
    versProfil: function () {
      var e = lireEtat();
      return { montant: e.montant, sens: e.sens, periode: e.periode, secteur: e.secteur, nombreSalaires: e.nombreSalaires,
        chefDeFamille: e.chefDeFamille, enfants: e.enfants, etudiants: e.etudiants, handicapes: e.handicapes, parents: e.parents,
        primesImposables: e.primesImposables, primesNonCotisables: e.primesNonCotisables, avantagesNature: e.avantagesNature,
        indemnitesNonImposables: e.indemnitesNonImposables };
    },
    afficher: function () { placerToutes(false); if (dernier) calculer(false); }
  };

  function appliquerOffreB(b) {
    $("b-montant").value = nbsp(fSaisie.format(b.montant));
    cocher("b-secteur", b.secteur);
    compteurs.bSalaires = Math.max(MIN.bSalaires, Math.min(MAX.bSalaires, b.nombreSalaires || P.versements.parDefaut));
    offreBTouchee = true;
    majCompteurs();
  }

  $("vers-profil").addEventListener("click", function () {
    var O = window.Orbite, v = window.ModuleSalaire.versProfil(), p = O.profil();
    /* Nouveau salaire alors qu'un salaire est déjà enregistré : on demande à partir de quel mois il s'applique
       (historique du salaire) ; le reste (situation, primes…) est repris tout de suite. */
    if (p && p.montant > 0 && v.montant > 0 && !window.OrbiteCalcul.memeSalaire(v, p)) {
      var autres = Object.assign({}, v); delete autres.montant; delete autres.sens; delete autres.periode;
      O.majProfil(autres, { immediat: true });
      O.mettreAJourSalaire({ montant: v.montant, sens: v.sens, periode: v.periode });
      return;
    }
    O.majProfil(v, { immediat: true });
    O.toast("Votre profil reprend ces valeurs : votre orbite est à jour.");
  });

  /* Autres lignes de la fiche : modifiées dans le profil, reprises ici sans toucher au reste de la simulation. */
  var AO = window.Orbite;
  if (AO && AO.surProfil) AO.surProfil(function (sy, profil) {
    var pn = O.normaliser(profil), avant = JSON.stringify(fiche);
    fiche = { lignes: O.lignesAuMois(pn), impot: pn.activite === "retraite" ? null : pn.impotFiche };
    if (JSON.stringify(fiche) !== avant && dernier) calculer(false);
  });

  majCompteurs();
  placerToutes(false);
})();
