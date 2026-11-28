export interface ZeroShotConcept {
  label: string;
  prompts: readonly string[];
}

/**
 * Curated general-photography and screenshot/document concept vocabulary for
 * zero-shot SigLIP auto-tagging (multi-prompt ensembling, reuses loaded SigLIP embeddings at 0 extra VRAM).
 */
export const ZERO_SHOT_CONCEPTS: readonly ZeroShotConcept[] = [
  {
    label: "Sunset",
    prompts: [
      "a scenic photo of a sunset or golden hour sky",
      "orange and pink evening sky at dusk",
    ],
  },
  {
    label: "Sunrise",
    prompts: [
      "a photo of sunrise morning light",
      "early dawn sky with rising sun over the horizon",
    ],
  },
  {
    label: "Night",
    prompts: [
      "a night photography shot in the dark with lights",
      "outdoor night scene illuminated by streetlamps or neon",
    ],
  },
  {
    label: "Beach",
    prompts: [
      "a photo of a sandy beach and sea shore",
      "coastal shoreline with sand and gentle waves",
    ],
  },
  {
    label: "Ocean",
    prompts: [
      "a photo of ocean waves or sea water",
      "deep blue open sea horizon",
    ],
  },
  {
    label: "Mountain",
    prompts: [
      "a landscape photo of mountains or hills",
      "mountain peaks and scenic ridge view",
    ],
  },
  {
    label: "Forest",
    prompts: [
      "a photo of a green forest and tall trees",
      "woodland trail surrounded by lush trees",
    ],
  },
  {
    label: "Sky",
    prompts: [
      "a photo dominated by blue sky and clouds",
      "bright daytime sky with fluffy white clouds",
    ],
  },
  {
    label: "Rain",
    prompts: [
      "a rainy weather photo with raindrops or wet streets",
      "rainwater puddles and overcast rainy day",
    ],
  },
  {
    label: "Snow",
    prompts: [
      "a winter photo with snow",
      "snow-covered landscape or falling snowflakes",
    ],
  },
  {
    label: "Flower",
    prompts: [
      "a close-up photo of flowers or blossoms",
      "colorful blooming flower petals in a garden",
    ],
  },
  {
    label: "Plant",
    prompts: [
      "a photo of green plants or foliage",
      "potted houseplants or tropical green leaves",
    ],
  },
  {
    label: "Cat",
    prompts: [
      "a photo of a cat or kitten",
      "a domestic feline sitting or sleeping",
    ],
  },
  {
    label: "Dog",
    prompts: [
      "a photo of a dog or puppy",
      "a pet dog looking at the camera or playing",
    ],
  },
  {
    label: "Bird",
    prompts: ["a photo of a bird", "a wild or pet bird perched or flying"],
  },
  {
    label: "Portrait",
    prompts: [
      "a portrait photograph of a person",
      "a close-up selfie or headshot of someone",
    ],
  },
  {
    label: "Group Photo",
    prompts: [
      "a group photo of several people together",
      "friends or family posing together in a photo",
    ],
  },
  {
    label: "Food",
    prompts: [
      "a photo of a plated meal or delicious food",
      "a dish served on a dining table",
    ],
  },
  {
    label: "Coffee & Drinks",
    prompts: [
      "a photo of coffee, tea, or a beverage cup",
      "latte art mug or iced drink on a cafe table",
    ],
  },
  {
    label: "Dessert",
    prompts: [
      "a photo of cake, pastry, or sweet dessert",
      "bakery sweets, ice cream, or chocolate dessert",
    ],
  },
  {
    label: "Cityscape",
    prompts: [
      "a photo of city skyline buildings and urban towers",
      "downtown skyscrapers and metropolis view",
    ],
  },
  {
    label: "Street",
    prompts: [
      "a street photography shot with roads and buildings",
      "urban sidewalk, crosswalk, or city traffic",
    ],
  },
  {
    label: "Architecture",
    prompts: [
      "a photo focusing on building architecture or interior design",
      "modern or historic building facade and structure",
    ],
  },
  {
    label: "Car",
    prompts: [
      "a photo of a car or automobile",
      "a parked or driving passenger vehicle",
    ],
  },
  {
    label: "Motorcycle",
    prompts: [
      "a photo of a motorcycle or motorbike",
      "a scooter or two-wheeled motorbike",
    ],
  },
  {
    label: "Indoor",
    prompts: [
      "an indoor room interior photo",
      "inside a house, bedroom, or living space",
    ],
  },
  {
    label: "Workspace",
    prompts: [
      "a photo of a desk setup, computer monitor, or workspace",
      "home office desk with monitor and keyboard",
    ],
  },
  {
    label: "Laptop & Tech",
    prompts: [
      "a photo of a laptop, phone, keyboard, or electronics gadget",
      "computer hardware, smartphone, or tech device",
    ],
  },
  {
    label: "Document",
    prompts: [
      "a photo or scan of a printed paper document, form, or page",
      "official paperwork, certificate, or printed sheet with text",
    ],
  },
  {
    label: "Receipt",
    prompts: [
      "a photo of a paper shopping receipt, bill, or invoice",
      "a close-up of a printed store receipt or payment slip",
    ],
  },
  {
    label: "Screenshot",
    prompts: [
      "a digital computer or mobile phone UI screenshot",
      "a screen capture of an app, website, or software interface",
    ],
  },
  {
    label: "Chat & Social",
    prompts: [
      "a screenshot of messaging chat bubbles or social media post",
      "mobile chat conversation thread or social feed capture",
    ],
  },
  {
    label: "Meme",
    prompts: [
      "an internet meme image with humorous caption text",
      "a funny reaction image or edited joke picture",
    ],
  },
  {
    label: "Book & Notes",
    prompts: [
      "a photo of a book page, notebook, or handwritten notes",
      "open book or study notebook on a desk",
    ],
  },
  {
    label: "Art & Illustration",
    prompts: [
      "a digital artwork, painting, or drawing illustration",
      "hand-drawn sketch, painting, or stylized illustration",
    ],
  },
  {
    label: "Travel",
    prompts: [
      "a travel vacation photograph at a landmark or tourist spot",
      "sightseeing trip photo at a scenic destination",
    ],
  },
  {
    label: "Celebration",
    prompts: [
      "a party, birthday, or festive celebration photo",
      "holiday gathering with decorations or birthday cake",
    ],
  },
  {
    label: "Music",
    prompts: [
      "a photo of a musical instrument, concert, or stage",
      "live band performance or guitar and audio gear",
    ],
  },
  {
    label: "Sports",
    prompts: [
      "a photo of sports activity, gym, or athletics",
      "outdoor exercise, running, or stadium sport",
    ],
  },
  {
    label: "Shopping",
    prompts: [
      "a photo of retail products, store shelves, or shopping items",
      "supermarket aisles, mall store, or packaged goods",
    ],
  },
  {
    label: "Penetration",
    prompts: [
      "explicit penetration with penis inside vagina or anus",
      "close-up of sexual penetration during intercourse",
      "penis clearly inserted into pussy or ass",
      "hardcore penetration sex scene",
    ],
  },
  {
    label: "Nude",
    prompts: [
      "a nude person with exposed genitals and breasts",
      "naked body fully visible without clothes",
      "explicit full frontal nudity photograph",
    ],
  },
  {
    label: "Nude Selfie",
    prompts: [
      "a nude selfie photo of a person",
      "mirror selfie of a naked person",
    ],
  },
  {
    label: "Close-up Genitals",
    prompts: [
      "extreme close-up of vagina or penis",
      "detailed genitals close-up photo",
      "pussy or dick filling the frame",
    ],
  },
  {
    label: "Topless",
    prompts: [
      "a woman topless with bare breasts visible",
      "nude upper body and exposed nipples",
      "topless photo showing bare chest",
    ],
  },
  {
    label: "Lingerie",
    prompts: [
      "a person wearing sexy lingerie, bra and panties",
      "erotic lingerie photoshoot with lace underwear",
      "woman in sheer stockings and revealing lingerie",
    ],
  },
  {
    label: "Explicit Sex",
    prompts: [
      "explicit sexual intercourse penetration visible",
      "hardcore sex scene with genitals in contact",
      "pornographic image of people having sex",
    ],
  },
  {
    label: "Oral Sex",
    prompts: [
      "oral sex blowjob with penis in mouth",
      "cunnilingus or fellatio explicit close-up",
      "person performing oral sex on genitals",
    ],
  },
  {
    label: "Masturbation",
    prompts: [
      "person masturbating with hand on genitals",
      "explicit solo masturbation photo",
      "finger or toy inserted in vagina or stroking penis",
    ],
  },
  {
    label: "Cumshot",
    prompts: [
      "visible cumshot or semen on body or face",
      "ejaculation with cum dripping on skin",
      "creampie or facial with semen visible",
    ],
  },
  {
    label: "Feet & Fetish",
    prompts: [
      "close-up of feet and toes in erotic pose",
      "foot fetish photo with bare feet and high heels",
      "soles of feet or footjob scene",
    ],
  },
  {
    label: "Erotic Pose",
    prompts: [
      "seductive erotic pose with spread legs",
      "sexual pose emphasizing genitals and breasts",
      "provocative nude or semi-nude posing for camera",
    ],
  },
];
