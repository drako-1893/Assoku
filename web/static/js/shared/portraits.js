const svgNamespace = "http://www.w3.org/2000/svg";

export function portraitAssetUrl(stem) {
  return new URL(`../../resources/personajes/${stem}.svg`, import.meta.url).href;
}

export function portraitLayerUrl(sex, layer, number) {
  return portraitAssetUrl(`${sex}-${layer}-${number}`);
}

function composePortrait(sex, base, clothes, hair, { outfit, helmet, piece } = {}, viewBox = "0 0 120 140") {
  const portrait = document.createElementNS(svgNamespace, "svg");
  portrait.setAttribute("class", "character-portrait");
  portrait.setAttribute("viewBox", viewBox);
  portrait.setAttribute("aria-hidden", "true");

  const layers = piece
    ? [`piece-${piece}`]
    : [`${sex}-base-${base}`, outfit ? `outfit-${outfit}` : `${sex}-clothes-${clothes}`, `${sex}-hair-${hair}`];
  if (!piece && helmet) layers.push(`helmet-${helmet}`);
  for (const stem of layers) {
    const id = `portrait-${stem}`;
    const embedded = document.getElementById(id);
    const artwork = document.createElementNS(svgNamespace, embedded ? "use" : "image");
    artwork.setAttribute("href", embedded ? `#${id}` : portraitAssetUrl(stem));
    if (!embedded) {
      artwork.setAttribute("width", "120");
      artwork.setAttribute("height", "140");
    }
    portrait.append(artwork);
  }
  return portrait;
}

export function createPortrait(sex, base, clothes, hair, equipment) {
  const portrait = composePortrait(sex, base, clothes, hair, equipment);
  portrait.setAttribute("width", "120");
  portrait.setAttribute("height", "140");
  return portrait;
}

export function participantPortrait(levelId, person) {
  let hash = 0;
  for (const character of `${levelId}:${person.initial}`) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  // The odd multiplier keeps the 256 variant numbers distinct for unique initials.
  const variant = hash & 255;
  const sex = person.sex ?? (hash & 256 ? "female" : "male");
  return composePortrait(sex, (variant >> 6) + 1, ((variant >> 3) & 7) + 1, (variant & 7) + 1, person, "0 10 120 120");
}
