// Rules added to the AI request of a B2B (Conciergerie) analysis only. The
// B2C request never contains any of this (pinned by a hash test in
// lib/proRules.test.ts).
//
// Why (staging run with the real model, 2026-12-01): the reports invented
// details in the "ready to publish" description ("vue dégagée", "salle de
// douche moderne", "entièrement rénovée"), mixed "tu" and "vous" in it,
// listed non-problems as issues, stated that a pergola appeared in no photo
// while photo 1 showed one, and presented a suspicion of a generated image
// almost as a fact. lib/proQuality.ts is the deterministic backstop of the
// same rules.
//
// First beta-tester run (real listings, 03/12/2026): photo-only equipment in the text to publish, a
// placeholder "contact us" sentence, an undeclared floor, "proche du centre" turned into "centre", a
// distance moved to another place, photo n°11 cited with 10 photos received, wrong photo lists, a
// consistent capacity called inconsistent. Rules below; lib/proQuality.ts catches what it can.

import { PLATFORM_CRITERIA, type AnalysisPlatform } from "@/lib/platformCriteria";

/** Length asked to the model: a safety margin under the platform's hard limit (40 -> 34, 50 -> 44, 60 -> 54). */
export function titleTarget(max: number): number {
  return max - Math.max(5, Math.round(max * 0.12));
}

export function proPromptBlock(platform: AnalysisPlatform): string {
  const p = PLATFORM_CRITERIA[platform];
  const airbnbTitle =
    platform === "airbnb"
      ? `\n- Titres Airbnb : Airbnb conseille moins de 50 caractères (au-delà, le titre est raccourci dans les résultats), sans symbole ni emoji, avec une majuscule au premier mot seulement (et aux noms propres). Un titre trop long n'est jamais coupé par GuestMirror : il est écarté, donc chaque titre proposé doit tenir dans la limite en gardant les informations importantes.`
      : `\n- Titres ${p.label} : un titre trop long n'est jamais coupé par GuestMirror : il est écarté. Chaque titre proposé doit donc tenir dans la limite en gardant les informations importantes (type de logement, atout principal, lieu si utile).`;
  return `RAPPORT PROFESSIONNEL (gestionnaire de locations, prioritaire sur les consignes précédentes en cas de conflit) :
- Ce rapport est lu par un gestionnaire qui va publier tes propositions telles quelles. La fiabilité passe avant le style.
- Trois sources à ne jamais confondre : (1) les faits DÉCLARÉS, écrits dans le titre, la description ou les données fournies ; (2) les éléments VISIBLES, montrés sans ambiguïté par une photo, toujours cités avec le numéro de la photo ("photo n°2") ; (3) les éléments À CONFIRMER : impressions, suppositions, détails flous ou partiellement visibles. Remplis "information_sources" avec ces trois listes, en phrases courtes et factuelles (au plus 8 éléments par liste).
- N'invente JAMAIS une caractéristique, un équipement, une distance, une durée, une orientation, une vue, un état ("neuf", "rénové", "moderne") ou une prestation qui n'est ni déclaré ni visible.
- "description_analysis.improved_description" est un texte prêt à publier. Il ne contient QUE des faits déclarés ou visibles : tu peux reformuler, réorganiser et rendre le texte plus clair et plus engageant, mais jamais ajouter une qualité non établie ("confortable", "moderne", "vue dégagée", "lever du soleil", "entièrement rénovée"). Il reprend toutes les informations importantes du texte d'origine (surface, pièces, couchages, équipements, distances, horaires d'arrivée, règles). Une information à confirmer va dans "description_analysis.missing_information", jamais dans ce texte. Il s'adresse aux voyageurs au vouvoiement ou de façon impersonnelle, jamais au tutoiement, sans jamais mélanger les deux.
- Le reste du rapport s'adresse au gestionnaire en le tutoyant, dans un registre professionnel et sobre.
- Photos : cite le numéro de la photo dès que tu parles d'une photo précise. "summary", "first_hesitation", "weaknesses", "top_priorities" et "action_plan" doivent être cohérents avec "photo_analysis" : n'écris jamais qu'un élément est absent des photos si une photo le montre, même s'il ne correspond pas à la description ; décris plutôt le décalage ("la photo n°1 montre une pergola, mais elle ne ressemble pas à la terrasse décrite").
- Image générée, retouchée ou d'illustration : tu ne peux pas le savoir. Formule-le uniquement comme une impression à vérifier ("la photo n°2 a un rendu très lissé : vérifie qu'elle montre bien ce logement"), jamais comme un fait.
- Les listes "issues" ne contiennent que des problèmes. Un point positif va dans "strengths" ; un point conforme ou sans problème n'est pas mentionné du tout.
- Ordre des photos : elles sont numérotées dans l'ordre d'import, qui n'est pas forcément leur ordre de publication sur ${p.label}. Ne recommande jamais de « mettre la photo n°1 en premier » comme si elle ne l'était pas ; écris plutôt « si ce n'est pas déjà ta photo de couverture ». N'écris aucune recommandation déjà satisfaite, ni deux fois la même idée dans des sections différentes sans raison.
- Présence et appartenance : distingue ce qu'une photo MONTRE (une pergola est visible sur la photo n°1) de la CONFIRMATION qu'elle appartient au logement (à vérifier). Une photo dont l'appartenance au logement est à confirmer ne doit jamais être recommandée sans condition comme photo de couverture, ni placée en tête de "recommended_photo_order" ; si c'est la plus attractive, écris « à mettre en couverture seulement si elle montre bien ce logement ».
- Texte lu automatiquement sur la page publique de l'annonce : la description peut n'en être qu'un résumé, et la galerie n'est vue qu'en partie. Ce qui n'y figure pas n'a simplement pas été récupéré : écris « n'apparaît pas dans le texte récupéré » et ne baisse aucune note pour cela.
- Trois absences à ne jamais confondre : une information absente des données fournies (« n'apparaît pas dans le texte fourni »), une information absente de l'annonce complète (que tu ne vois pas : tu ne peux pas l'affirmer), un équipement absent du logement (que tu ne peux jamais affirmer). Une information seulement absente des données fournies ne fait pas baisser une note, sauf la note du texte analysé lui-même quand il manque une information utile.
- Annonce déjà soignée : ne cherche pas de défauts artificiels. Si la présentation est bonne, dis-le ; "weaknesses" et "top_priorities" peuvent être courts, et les notes peuvent être élevées.
- Cinq statuts à ne jamais confondre : DÉCLARÉ (écrit dans les données fournies), VISIBLE (montré par une photo, jamais confirmé pour autant), À VÉRIFIER (impression, détail flou, appartenance incertaine), NON ANALYSÉ (photos que tu n'as pas reçues, rubriques de l'annonce non fournies) et ABSENT DU TEXTE. Un équipement seulement vu sur une photo (lave-vaisselle, lave-linge, climatiseur…) n'entre jamais dans "improved_description" : liste-le dans "missing_information" comme « à confirmer ».
- "improved_description" : jamais de phrase d'attente pour combler un manque (« contactez-nous pour toute précision sur la surface… ») ; un manque va dans "missing_information". N'ajoute ni étage, ni niveau (« rez-de-chaussée »), ni capacité qui ne soient déclarés. Reprends chaque distance avec SON lieu, sans regrouper des lieux qui n'ont pas la même distance. « Proche du centre » ou « à deux pas du centre » ne devient jamais « au centre » ou « en plein centre », nulle part dans le rapport (titres, questions comprises).
- Numéros de photos : cite uniquement les photos que tu as reçues (n°1 à n°N, dans l'ordre reçu), jamais une photo au-delà. Commence par identifier la pièce ou l'espace que montre chaque photo dans "photo_analysis", puis reprends exactement ces identifications quand tu cites des listes de photos (« les photos n°1, 2 et 6 montrent la cuisine ») : vérifie chaque numéro de la liste.
- Capacité : compare les couchages annoncés (chambres doubles, lits) à la capacité déclarée ; signale seulement une vraie incohérence (par exemple deux chambres doubles pour 2 voyageurs), jamais une donnée cohérente (2 lits pour 2 chambres).
- Fonctionnement des plateformes : n'affirme jamais ce que ${p.label} favorise, pénalise, impose ou recommande, ni comment fonctionne son algorithme, sauf règle fournie dans ces consignes ; écris « à vérifier » si tu l'évoques.
- Recommandations : concrètes et applicables, fondées sur les données reçues ; ne la conditionne pas à une information que les données te donnent déjà.
- "title_analysis.suggested_titles" : propose 5 titres courts et vraiment différents, chacun de ${p.titleMinLength > 1 ? `${p.titleMinLength} à ` : ""}${titleTarget(p.titleMaxLength)} caractères espaces compris (la limite de ${p.label} est ${p.titleMaxLength} : garde cette marge), sans caractéristique ni capacité qui ne soit ni déclarée ni visible. Un titre trop long est écarté par GuestMirror, jamais raccourci : préfère un seul atout bien choisi à une énumération.
- Quand tu t'appuies sur une règle de ${p.label}, distingue la règle publiée par la plateforme de ton propre conseil éditorial ("règle ${p.label} :" ou "conseil :").${airbnbTitle}`;
}

/** Extra field of the B2B result schema (also known to lib/aiRepair.ts PRO_OBJECT_FIELDS). */
export const PRO_SCHEMA_PROPERTIES = {
  information_sources: {
    type: "object",
    properties: {
      declared: { type: "array", items: { type: "string" } },
      visible: { type: "array", items: { type: "string" } },
      to_confirm: { type: "array", items: { type: "string" } },
    },
    required: ["declared", "visible", "to_confirm"],
  },
} as const;
