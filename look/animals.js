// The child's animal: the nickname's word → its picture in animals/, and what the
// pages draw with it (tests/animals.test.js).
//
//   NMPPAnimals.file(nickname)        "Lapė 7" → "fox.svg"; null when there is none
//   NMPPAnimals.picture(nickname, cls) the picture, or a round chip with the first letter
//   NMPPAnimals.fill(node, nickname)  makes node the nickname's chip: the picture and the name
//   NMPPAnimals.sky(nickname, cls, …) the sky panel with the animal; more nodes go after it
//
// The pictures have an empty alt: the nickname is always written beside them.
(function (global) {
  "use strict";

  // From github.com/microsoft/fluentui-emoji, the Flat style, commit
  // 1ffb34c752ecf5d402f04cfb4b392c77f57c54bc; MIT, animals/LICENSE.txt. The only list of
  // the words in code; the same words in the same order are in trial_join.
  const ANIMALS = [
    ["Lapė", "fox.svg"],
    ["Vilkas", "wolf.svg"],
    ["Kiškis", "rabbit.svg"],
    ["Ežys", "hedgehog.svg"],
    ["Burundukas", "chipmunk.svg"],
    ["Pelėda", "owl.svg"],
    ["Bebras", "beaver.svg"],
    ["Ūdra", "otter.svg"],
    ["Barsukas", "badger.svg"],
    ["Stumbras", "bison.svg"],
    ["Lokys", "bear.svg"],
    ["Meškėnas", "raccoon.svg"],
    ["Gulbė", "swan.svg"],
    ["Erelis", "eagle.svg"],
    ["Antis", "duck.svg"],
    ["Balandis", "dove.svg"],
    ["Flamingas", "flamingo.svg"],
    ["Pingvinas", "penguin.svg"],
    ["Bitė", "bee.svg"],
    ["Drugelis", "butterfly.svg"],
    ["Boružė", "ladybug.svg"],
    ["Svirplys", "cricket.svg"],
    ["Skruzdė", "ant.svg"],
    ["Delfinas", "dolphin.svg"],
    ["Ruonis", "seal.svg"],
    ["Ryklys", "shark.svg"],
    ["Aštuonkojis", "octopus.svg"],
    ["Žuvis", "fish.svg"],
    ["Krabas", "crab.svg"],
    ["Panda", "panda.svg"],
    ["Koala", "koala.svg"],
    ["Kengūra", "kangaroo.svg"],
    ["Liūtas", "lion.svg"],
    ["Tigras", "tiger.svg"],
    ["Leopardas", "leopard.svg"],
    ["Zebras", "zebra.svg"],
    ["Žirafa", "giraffe.svg"],
    ["Lama", "llama.svg"],
    ["Žirgas", "horse.svg"],
    ["Vienaragis", "unicorn.svg"],
    ["Drakonas", "dragon.svg"],
    ["Dinozauras", "dinosaur.svg"],
    ["Krokodilas", "crocodile.svg"],
    ["Driežas", "lizard.svg"],
    ["Varlė", "frog.svg"],
    ["Katinas", "cat.svg"],
    ["Žiurkėnas", "hamster.svg"],
    ["Pelė", "mouse.svg"],
    ["Medūza", "jellyfish.svg"],
  ];

  // The pictures are beside this file, wherever the page that loads it is.
  const BASE = new URL("animals/", global.document.currentScript.src).href;
  const small = (word) => word.normalize("NFC").toLocaleLowerCase("lt");
  const FILES = new Map(ANIMALS.map(([word, file]) => [small(word), file]));

  // A word and, after it, a number. Small and capital letters are the same.
  function file(nickname) {
    const m = typeof nickname === "string" && /^\s*(\S+)(?:\s+\d+)?\s*$/.exec(nickname);
    return (m && FILES.get(small(m[1]))) || null;
  }

  function letter(nickname) {
    return (/\p{L}/u.exec(typeof nickname === "string" ? nickname.normalize("NFC") : "") || ["?"])[0].toLocaleUpperCase("lt");
  }

  function node(tag, cls, ...kids) {
    const n = global.document.createElement(tag);
    n.className = cls;
    n.append(...kids);
    return n;
  }

  function letterChip(nickname, cls) {
    const chip = node("span", `animal animal-letter ${cls}`, letter(nickname));
    chip.setAttribute("aria-hidden", "true");
    return chip;
  }

  function picture(nickname, cls) {
    const name = file(nickname);
    if (!name) return letterChip(nickname, cls);
    const img = node("img", `animal ${cls}`);
    img.alt = "";
    img.addEventListener("error", () => img.replaceWith(letterChip(nickname, cls)));
    img.src = BASE + name;
    return img;
  }

  function fill(chip, nickname) {
    chip.classList.add("nick");
    chip.replaceChildren(picture(nickname, "animal-small"), String(nickname));
    return chip;
  }

  function sky(nickname, cls, ...more) {
    const parts = ["sun", "cloud cloud-1", "cloud cloud-2", "hill"].map((c) => node("i", c));
    return node("div", `sky ${cls}`, ...parts, picture(nickname, "animal-big"), ...more);
  }

  global.NMPPAnimals = { ANIMALS, file, picture, fill, sky };
})(window);
