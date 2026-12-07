/* Bruder demo — single source of content for all three concepts and the owner view.
   Everything here comes from Bruder's own site and menu PDFs (see NOTES.md).
   Items marked confirm:true are shown with a visible "confirm" tag in the demos.
   Staff-editable in a real build: this file would be a sheet or CMS. */
window.BRUDER = {
  name: "Bruder Brewery & Kitchen",
  phone: "(407) 810-4712",
  tel: "+14078104712",
  whatsapp: "https://wa.me/14078104712",
  email: "team@usbruder.com",
  address: ["1280 Oviedo Mall Blvd, Space 1095", "Oviedo, FL 32765"],
  order: {
    toast: "https://www.toasttab.com/local/order/brewmade-usa-1280-oviedo-mall-boulevardspace-1095/",
    doordash: "https://www.doordash.com/store/brewmade-us-llc-bruder-oviedo-52423583/",
    ubereats: "https://www.ubereats.com/store/bruder-brewery-&-kitchen-1280-oviedo-mail-blvd/5aWLTTLAV3COhiIs2k8hHg"
  },
  maps: "https://www.google.com/maps/search/?api=1&query=Bruder+1280+Oviedo+Mall+Blvd+Oviedo+FL+32765",
  social: { instagram: "https://instagram.com/usbruder", facebook: "https://facebook.com/usbruder", tiktok: "https://tiktok.com/@usbruder" },

  /* 0 = Sunday. Times in 24h, Eastern. Sunday close is 9:00 on the site, 9:30 on Facebook. */
  hours: [
    { d: "Sunday", open: "12:00", close: "21:00", confirm: true },
    { d: "Monday", closed: true },
    { d: "Tuesday", open: "16:00", close: "22:00" },
    { d: "Wednesday", open: "16:00", close: "22:00" },
    { d: "Thursday", open: "16:00", close: "22:00" },
    { d: "Friday", open: "12:00", close: "23:00" },
    { d: "Saturday", open: "12:00", close: "23:00" }
  ],

  beers: [
    { id: "passion-fruit", name: "Passion Fruit", style: "Tropical fruit ale", abv: 5.0, ibu: 23, price: 6.5, color: "#F2A81D", tags: ["fruity", "light"], line: "Fresh. Tropical. Easy to love.", note: "Our most awarded beer, and the one that introduced thousands of people to Bruder.", badge: "Most awarded" },
    { id: "chocolate", name: "Chocolate", style: "Dark ale with Latin American cacao", abv: 8.5, ibu: 38, price: 7.9, color: "#5B2E1F", tags: ["dark"], line: "Rich. Smooth. Unforgettable.", note: "South America's first chocolate beer. Chocolate not as an ingredient, but as an experience.", badge: "Awarded" },
    { id: "coffee", name: "Coffee", style: "Schwarzbier with Colombian coffee", abv: 5.0, ibu: 30, price: 7.0, color: "#2B1A12", tags: ["dark"], line: "For coffee lovers. For beer lovers.", note: "High-altitude Colombian coffee meets traditional German Schwarzbier technique.", badge: "Awarded" },
    { id: "villa", name: "Villa de Leyva", style: "Witbier", abv: 5.0, ibu: 13, price: 6.5, color: "#D9B872", tags: ["light"], line: "Some places stay with you forever.", note: "Citrus, coriander and delicate spice. A beer meant to be shared and remembered." },
    { id: "barley-wine", name: "Barley Wine", style: "Plum-flavored British ale", abv: 10.7, ibu: 30, price: 9.9, color: "#7A2233", tags: ["dark"], line: "Great things take time.", note: "Dried plum, caramel and malt. Our most complex beer, and our most rewarding." },
    { id: "blonde", toast: "item-bruder-blonde_e9c5f0c6-0201-4ffd-b9e5-9b44e1d48950", name: "Blonde Ale", style: "Pilsner lager style, triple decoction", abv: 4.5, ibu: 25, price: 6.5, color: "#E8C860", tags: ["light"], line: "Simplicity takes mastery.", note: "Pure highland water and a centuries-old German method. Crisp, balanced, refreshing.", badge: "Awarded" },
    { id: "vienna", name: "Vienna Lager", style: "Vienna lager", abv: 4.5, ibu: 32, price: 6.5, color: "#B5612A", tags: ["light"], line: "The beer that loves food.", note: "Toasted bread, subtle caramel and a remarkably clean finish.", badge: "Awarded" },
    { id: "ipa65", name: "IPA 65", style: "English IPA", abv: 6.5, ibu: 65, price: 7.5, color: "#C9772B", tags: ["hoppy"], line: "Balance is our signature.", note: "Rich caramel malts and carefully selected hops, working together." },
    { id: "ginger-mint", name: "Ginger & Mint", style: "English botanical ale", abv: 5.0, ibu: 27, price: 6.5, color: "#5E9B5A", tags: ["light"], line: "Fresh botanicals. Timeless English brewing.", note: "Fresh ginger, mint and spearmint with a crisp, clean finish." },
    { id: "lulo", name: "Lulo", style: "Summer ale", abv: 5.0, ibu: 20, price: 6.5, color: "#8DA62A", tags: ["fruity", "light"], line: "One fruit. Endless character.", note: "Bright citrus from the tropical Andes, without becoming a sour beer.", img: "bottle-lulo" },
    { id: "mango-passion", name: "Mango & Passion Fruit", style: "Tropical fruit ale", abv: 5.0, ibu: 26, price: 6.5, color: "#B7B21C", tags: ["fruity", "light"], line: "Two fruits. One harmony.", note: "Ripe mango meets the delicate aroma of granadilla.", img: "bottle-mango-passion" },
    { id: "pineapple-peach", name: "Pineapple & Peach", style: "Fruited American wheat ale", abv: 5.0, ibu: 20, price: 6.5, color: "#E0661B", tags: ["fruity", "light"], line: "Bright, fruity, easy drinking.", note: "Sometimes the best beers are simply the easiest to share.", badge: "Awarded", img: "bottle-pineapple-peach" },
    { id: "maracuya-ipa", name: "Maracuyá IPA", style: "Passion fruit IPA", abv: 6.5, ibu: 60, price: 7.5, color: "#F0B323", tags: ["hoppy", "fruity"], line: "Where hops meet fruit.", note: "Expressive fruity hops paired with real passion fruit pulp.", img: "bottle-maracuya-ipa" },
    { id: "radler", name: "Radler", style: "Radler with mandarin lemon and cardamom", abv: 2.5, ibu: 11, price: 6.5, color: "#1F9A8F", tags: ["light", "fruity"], line: "Born to refresh. Crafted to enjoy.", note: "Light-bodied and crisp, made for slowing down and sharing good company.", img: "bottle-radler" },
    { id: "double-ipa", name: "Double IPA", style: "India pale ale", abv: 9.0, ibu: null, price: 9.9, color: "#14867F", tags: ["hoppy"], line: "Double the hops. Not the harshness.", note: "Citrus, floral and resinous aromas with a remarkably smooth profile.", img: "bottle-double-ipa" },
    { id: "imperial-stout", name: "Imperial Stout", style: "Imperial stout", abv: 8.5, ibu: 40, price: 6.5, color: "#1B2C55", tags: ["dark"], line: "Dark. Deep. Crafted for slow moments.", note: "Layers of dark chocolate, toasted bread, coffee and caramel.", img: "bottle-imperial-stout", priceConfirm: true }
  ],

  /* pair: beer ids, exactly as printed under each dish in the food menu */
  menu: [
    { cat: "Starters", items: [
      { n: "Crispy Onion Rings", d: "Beer-battered onion rings, stout sauce.", p: 10, pair: ["coffee", "passion-fruit"], img: "food-onion-rings" },
      { n: "Mediterranean Eggplant", d: "Slow-cooked eggplant over tomato pesto, goat cheese, fresh arugula.", p: 12, pair: ["villa", "passion-fruit"], img: "food-eggplant" },
      { n: "Chicken Wings", d: "Six wings, celery, carrots, choice of sweet & sour, chimichurri aioli or garlic sauce.", p: 16, pair: ["ipa65", "passion-fruit"], img: "food-wings", toast: "item-wings_1706f253-a5e8-44f3-b438-4ef1c46c6bfe" },
      { n: "Colombian Empanadas", d: "Two empanadas: chicken, beef or mixed, served with ají criollo.", p: 9, pair: ["villa", "passion-fruit"], img: "food-empanadas" },
      { n: "Green Pea Hummus", d: "Green pea hummus, sweet potato mousse, barley, pico de gallo, alfalfa sprout.", p: 10, pair: ["villa", "ginger-mint"], img: "food-hummus" },
      { n: "Kale & Quinoa Croquettes", d: "Crispy kale and quinoa croquettes with blue cheese cream.", p: 10, pair: ["villa", "passion-fruit"], img: "food-croquettes" },
      { n: "Bruder Potatoes", d: "Roasted herb potatoes.", p: 8, pair: ["mango-passion", "villa"], img: "food-bruder-potatoes" },
      { n: "Crispy Pork Ceviche", d: "Crispy pork belly, lime, avocado, sweet potato mousse, sweet drop peppers, red onion.", p: 16, pair: ["passion-fruit", "barley-wine"], img: "food-pork-ceviche", toast: "item-crispy-pork-ceviche_cfeb8e00-0aea-4fc4-858d-0d1ad4510685" },
      { n: "Pesto Roasted Potatoes", d: "Roasted potatoes, pesto, vegetables.", p: 10, pair: ["villa", "ginger-mint"], img: "food-pesto-potatoes" }
    ]},
    { cat: "From the Grill", items: [
      { n: "Chimichurri Steak", d: "Flame-grilled steak with chimichurri, served with mashed potatoes.", p: 32, pair: ["barley-wine", "coffee"], img: "food-steak" },
      { n: "Garlic Salmon", d: "Grilled salmon, roasted garlic olive oil, roasted vegetables, white rice.", p: 24, pair: ["villa", "passion-fruit"], img: "food-salmon" },
      { n: "Bruder Mixed Grill", d: "Churrasco steak, beer-roasted chicken breast, crispy pork belly, sweet plantains, roasted potatoes, salad, chimichurri, Bruder vinaigrette, garlic-cilantro aioli.", p: 66, pair: ["barley-wine", "villa"], img: "food-mixed-grill" },
      { n: "Drunken Sausage", d: "Colombian-style sausage, red wine demi-glace, roasted potatoes.", p: 14, pair: ["barley-wine", "chocolate"], img: "food-sausage" },
      { n: "Beer Roasted Chicken", d: "Beer-marinated chicken quarter, roasted potatoes, sweet plantains.", p: 20, pair: ["passion-fruit", "mango-passion"], img: "food-chicken", toast: "item-dipsy-chicken_c28326ac-aa78-439c-8a36-c369cc6c56c2" }
    ]},
    { cat: "Greens, Soup & Dessert", items: [
      { n: "Bruder Salad", d: "Spring greens, cherry tomatoes, red onion, sweet peppers, marinated mushrooms, goat cheese, house vinaigrette.", p: 16, pair: ["villa", "ginger-mint"], img: "food-salad" },
      { n: "Pumpkin Soup", d: "Creamy pumpkin soup, herb oil, heavy cream, roasted pumpkin seeds.", p: 8, pair: ["coffee", "barley-wine"], img: "food-pumpkin-soup" },
      { n: "Cake", d: "Chocolate or carrot.", p: 10, pair: [], img: "food-chocolate-cake" }
    ]},
    { cat: "Burgers", sub: "Served with fries or house salad", items: [
      { n: "Blue Cheese Burger", d: "Blue cheese sauce, onion jam, brioche bun, arugula.", p: 16, pair: ["barley-wine", "coffee"], img: "food-blue-cheese-burger" },
      { n: "Tropical Burger", d: "Red onion jam, garlic cilantro aioli, blue cheese, sweet plantains.", p: 16, pair: ["passion-fruit", "pineapple-peach"], img: "food-tropical-burger" },
      { n: "Peppercorn Burger", d: "Peppercorn sauce, crispy onions.", p: 16, pair: ["barley-wine", "ipa65"], img: "food-peppercorn-burger" },
      { n: "Bacon Cheese Burger", d: "Lettuce, tomatoes, applewood bacon, white American cheese, ketchup.", p: 16, pair: ["passion-fruit", "villa"], img: "food-bacon-cheese-burger" },
      { n: "Vegan Burger", d: "Veggie patty, pickled beets, crispy onions, yellow mustard.", p: 16, pair: ["villa", "ginger-mint"], img: "food-vegan-burger", toast: "item-vegan-burger_aab0cc91-becf-41ec-bd0a-c6645266275f" },
      { n: "Crispy Chicken", d: "Crispy chicken breast patty, yellow mustard, coleslaw.", p: 15, pair: ["passion-fruit", "villa"], img: "food-crispy-chicken" }
    ]},
    { cat: "Brick Oven Pizzas", sub: "8 inches", items: [
      { n: "Tropical Pizza", d: "Sweet plantains, bacon, parmesan.", p: 16, pair: ["passion-fruit", "mango-passion"], img: "food-tropical-pizza" },
      { n: "Hawaiian Pizza", d: "Pineapple, bacon, ham.", p: 16, pair: ["passion-fruit", "radler"], img: "food-hawaiian-pizza", toast: "item-hawaii-pizza_110edcf6-4885-4c6c-8012-ad2aa8cad2ca" },
      { n: "Tomato & Parmesan Pizza", d: "Tomato, parmesan crisp, basil mayo.", p: 16, pair: ["villa", "ginger-mint"], img: "food-tomato-parmesan-pizza" },
      { n: "Pepperoni Pizza", d: "Pepperoni, mozzarella.", p: 16, pair: ["ipa65", "coffee"], img: "food-pepperoni-pizza" }
    ]},
    { cat: "Kids", items: [
      { n: "Mini Burger", d: "A juicy, bite-sized cheeseburger with crispy fries.", p: 10, pair: [], img: "food-peppercorn-burger", sim: 1 },
      { n: "Chicken Tenders & Fries", d: "Golden, crispy chicken strips served with fries.", p: 10, pair: [], img: "food-crispy-chicken", sim: 1 },
      { n: "Mini Pizza", d: "A classic, personal-sized cheese pizza.", p: 10, pair: [], img: "food-pepperoni-pizza", sim: 1 }
    ]}
  ],
  highlights: ["Tropical Pizza", "Colombian Empanadas", "Chimichurri Steak", "Drunken Sausage", "Crispy Pork Ceviche", "Pumpkin Soup"],

  /* Weekly programming as posted on Bruder's Facebook (Nov 2026). Not on the current site. All to confirm. */
  events: [
    { dow: 2, name: "Beer Pairing / Golden Oldies Trivia", short: "Trivia & Pairing", blurb: "Alternating Tuesdays: a guided beer pairing, or Golden Oldies trivia.", type: "Games", time: "19:00" },
    { dow: 3, name: "Family Night", short: "Family Night", blurb: "Free mini pizza for kids 12 and under with an adult entrée, and 30% off desserts. Dine-in.", type: "Family", time: "16:00" },
    { dow: 4, name: "Salsa Night / Bingo Night", short: "Salsa & Bingo", blurb: "Alternating Thursdays: salsa on the floor, or bingo at the table.", type: "Music", time: "19:30" },
    { dow: 5, name: "Dinner & Wine", short: "Dinner & Wine", blurb: "25% off wine from 8:30 to 10 PM.", type: "Dinner", time: "20:30" },
    { dow: 6, name: "Saturday Lunch", short: "Saturday Lunch", blurb: "Doors at noon. Long tables, cold beer, the full kitchen.", type: "Dinner", time: "12:00" },
    { dow: 0, name: "Football Sunday", short: "Football Sunday", blurb: "The games on the big screens from open to close.", type: "Games", time: "12:00" }
  ],

  /* Real, attributed snippets. Permission needed before a live site uses them. */
  reviews: [
    { q: "My daughter and I shared a wonderful meal at Bruder, where we thoroughly enjoyed the Tropical Pizza. The Passion Fruit Beer paired perfectly with it.", by: "Laura Rhines", src: "Google review" },
    { q: "This spot is such a great addition to Oviedo. The restaurant has great vibes and even better beer and service!", by: "Katherine Deery", src: "Google review" },
    { q: "Bruder has winning pieces in place: a handsome space, a thoughtful bill of fare and quality beer.", by: "Orlando Weekly", src: "Oct 29, 2026" }
  ],
  awards: [
    { img: "award-world-beer-awards", name: "World Beer Awards, London" },
    { img: "award-us-open-beer-championship", name: "US Open Beer Championship, Atlanta" },
    { img: "award-monde-selection", name: "Monde Selection, Bordeaux" },
    { img: "award-superior-taste-awards", name: "Superior Taste Awards, Brussels" },
    { img: "award-european-beer-challenge", name: "European Beer Challenge, London" }
  ]
};
