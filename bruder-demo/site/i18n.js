/* English / Español. Loads first: sets <html lang>, then translates the page once it is built
   and anything added later (popups, quiz). Dish and beer names stay as printed on Bruder's menu. */
(function () {
  var KEY = "bruder-lang", H = document.documentElement, saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  var lang = saved || ((navigator.language || "").toLowerCase().indexOf("es") === 0 ? "es" : "en");
  H.lang = lang;

  window.BLANG = {
    lang: lang,
    set: function (l) {
      try { localStorage.setItem(KEY, l); } catch (e) {}
      try { if (window.BUNDLE_PAGE) sessionStorage.setItem("bruder-page", window.BUNDLE_PAGE()); } catch (e) {}
      location.reload();
    }
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-lang]"); if (!b) return;
    e.preventDefault(); if (b.getAttribute("data-lang") !== lang) window.BLANG.set(b.getAttribute("data-lang"));
  });
  document.addEventListener("DOMContentLoaded", function () {
    [].forEach.call(document.querySelectorAll("[data-lang]"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-lang") === lang); });
  });
  if (lang !== "es") return;

  var ES = {
    /* navigation & chrome */
    "Home": "Inicio", "Start here": "Empieza aquí", "Food": "Comida", "Beer": "Cerveza", "Events": "Eventos", "Private Events": "Eventos privados",
    "Our Story": "Nuestra historia", "Reviews": "Reseñas", "Blog": "Blog", "Visit": "Visítanos", "Menu": "Menú", "Close": "Cerrar",
    "The full kitchen menu": "El menú completo de la cocina", "All 16 on tap": "Las 16 cervezas", "This week's nights": "Las noches de esta semana",
    "Parties & groups": "Fiestas y grupos", "Who we are": "Quiénes somos", "What guests say": "Lo que dicen los clientes", "Beer stories": "Historias de cerveza",
    "Hours & directions": "Horario y cómo llegar", "Reserve": "Reservar", "Reserve a table": "Reservar mesa", "Call": "Llamar", "Directions": "Cómo llegar",
    "Get directions": "Cómo llegar", "Get directions →": "Cómo llegar →", "Call (407) 810-4712": "Llamar (407) 810-4712", "Skip to content": "Saltar al contenido",
    "Open site menu": "Abrir menú del sitio", "Site menu": "Menú del sitio", "Primary": "Principal", "Site": "Sitio", "Bruder Brewery & Kitchen, home": "Bruder Brewery & Kitchen, inicio",
    "Concept demo": "Demo de concepto", "by JP Silva Digital · not Bruder’s live site · bookings are simulated": "por JP Silva Digital · no es el sitio oficial de Bruder · las reservas son simuladas",
    "Owner view": "Vista del dueño", "Demo navigation": "Navegación de la demo", "Concept demo by JP Silva Digital": "Demo de concepto por JP Silva Digital",
    "Bruder. Please drink responsibly.": "Bruder. Bebe con moderación.", "Good beer. Good food. Good people.": "Buena cerveza. Buena comida. Buena gente.",
    "Explore": "Explora", "Follow": "Síguenos", "Google profile": "Perfil de Google", "Ask AI about us": "Pregúntale a la IA sobre nosotros", "Gift cards": "Tarjetas de regalo",
    "Email:": "Correo:", "Opening hours": "Horario", "Photo": "Foto", "More on Instagram": "Más en Instagram", "Photos on Google": "Fotos en Google",
    "To confirm with Bruder before launch": "Por confirmar con Bruder antes del lanzamiento",
    "Monday": "Lunes", "Tuesday": "Martes", "Wednesday": "Miércoles", "Thursday": "Jueves", "Friday": "Viernes", "Saturday": "Sábado", "Sunday": "Domingo", "Closed": "Cerrado",
    "/ Beer": "/ Cerveza", "/ Blog": "/ Blog", "/ Events": "/ Eventos", "/ Food": "/ Comida", "/ Our Story": "/ Nuestra historia", "/ Private Events": "/ Eventos privados", "/ Reviews": "/ Reseñas", "/ Visit": "/ Visítanos",

    /* page titles */
    "Bruder Brewery & Kitchen | Craft Beer & Latin Kitchen in Oviedo, FL": "Bruder Brewery & Kitchen | Cerveza artesanal y cocina latina en Oviedo, FL",
    "Food Menu | Burgers, Pizza & Latin Kitchen | Bruder Oviedo": "Menú de comida | Hamburguesas, pizza y cocina latina | Bruder Oviedo",
    "Craft Beer List | 16 Award-Winning Beers | Bruder Oviedo": "Cervezas artesanales | 16 cervezas premiadas | Bruder Oviedo",
    "Events This Week | Trivia, Salsa & Family Night | Bruder Oviedo": "Eventos de la semana | Trivia, salsa y noche familiar | Bruder Oviedo",
    "Private Events & Group Dining in Oviedo, FL | Bruder Brewery & Kitchen": "Eventos privados y grupos en Oviedo, FL | Bruder Brewery & Kitchen",
    "Our Story | Colombian Craft Beer Since 2009 | Bruder Oviedo": "Nuestra historia | Cerveza artesanal colombiana desde 2009 | Bruder Oviedo",
    "Reviews | What Guests Say About Bruder Brewery & Kitchen, Oviedo": "Reseñas | Lo que dicen de Bruder Brewery & Kitchen, Oviedo",
    "Blog | Beer Stories from Bruder Brewery & Kitchen": "Blog | Historias de cerveza de Bruder Brewery & Kitchen",
    "Hours, Directions & Contact | Bruder Brewery & Kitchen, Oviedo Mall": "Horario, cómo llegar y contacto | Bruder Brewery & Kitchen, Oviedo Mall",
    "Villa de Leyva: the beer named after a town square | Bruder Blog": "Villa de Leyva: la cerveza que lleva el nombre de una plaza | Blog de Bruder",
    "South America's first chocolate beer | Bruder Blog": "La primera cerveza de chocolate de Sudamérica | Blog de Bruder",
    "What is a Radler? A ride worth sharing | Bruder Blog": "¿Qué es una Radler? Un paseo para compartir | Blog de Bruder",

    /* home */
    "Craft Brewery & Kitchen · Oviedo, FL": "Cervecería artesanal y cocina · Oviedo, FL", "Exotic ingredients.": "Ingredientes exóticos.",
    "Timeless brewing traditions.": "Tradiciones cerveceras de siempre.",
    "Colombian craft beer and a Latin kitchen inside Oviedo Mall. Sixteen beers, a brick oven, and a table with your name on it.": "Cerveza artesanal colombiana y cocina latina dentro de Oviedo Mall. Dieciséis cervezas, un horno de ladrillo y una mesa con tu nombre.",
    "Tonight at Bruder": "Esta noche en Bruder", "Next at Bruder": "Próximamente en Bruder",
    "16 on tap, from $6.50": "16 cervezas, desde $6.50", "Burgers, brick-oven pizza, grill": "Hamburguesas, pizza al horno de ladrillo, parrilla",
    "Something on six nights a week": "Algo pasa seis noches a la semana", "Inside Oviedo Mall": "Dentro de Oviedo Mall",
    "The beer": "La cerveza", "Start with what’s in the glass": "Empieza por lo que hay en el vaso",
    "Passion fruit, lulo, cacao and coffee, brewed the German way. Sixteen beers on the list.": "Maracuyá, lulo, cacao y café, elaborados al estilo alemán. Dieciséis cervezas en la carta.",
    "Find your beer": "Encuentra tu cerveza", "See all 16 beers": "Ver las 16 cervezas",
    "The kitchen": "La cocina", "Good food, made for sharing": "Buena comida, hecha para compartir",
    "Burgers, brick-oven pizzas, Colombian empanadas and plates from the grill. Family friendly, with a kids menu.": "Hamburguesas, pizzas al horno de ladrillo, empanadas colombianas y platos de la parrilla. Ideal para familias, con menú infantil.",
    "See the full food menu": "Ver el menú completo", "Pair with": "Acompáñala con", "Order": "Pedir",
    "This week at Bruder": "Esta semana en Bruder", "Something on, six nights a week": "Algo pasa, seis noches a la semana",
    "Trivia, family night, salsa, football. Save a spot in two taps.": "Trivia, noche familiar, salsa y fútbol americano. Aparta tu lugar en dos toques.",
    "All events": "Todos los eventos", "Next up": "Lo próximo", "Save a spot": "Apartar lugar", "+ Add to calendar": "+ Agregar al calendario",
    "Private events & groups": "Eventos privados y grupos", "Bring the whole table": "Trae a todo el grupo",
    "Birthdays, team dinners, the game with thirty friends. Tell us the date and the headcount, and we’ll build the night around it.": "Cumpleaños, cenas de equipo, el partido con treinta amigos. Dinos la fecha y cuántos son, y armamos la noche a tu medida.",
    "Plan your event": "Planea tu evento", "How it works": "Cómo funciona",
    "Guests say": "Lo que dicen", "on Google": "en Google", "All reviews": "Todas las reseñas", "Google review": "Reseña de Google", "Read on Google →": "Leer en Google →",
    "Our story · Est. 2009": "Nuestra historia · Desde 2009", "Two brothers. One idea worth sharing.": "Dos hermanos. Una idea para compartir.",
    "“Bruder” means brother. Two engineer brothers set out to honor German brewing tradition with the fruits and flavors of Colombia. Oviedo is our first home in the United States.": "“Bruder” significa hermano. Dos hermanos ingenieros se propusieron honrar la tradición cervecera alemana con las frutas y los sabores de Colombia. Oviedo es nuestro primer hogar en Estados Unidos.",
    "Read our story": "Lee nuestra historia", "Plenty of parking, minutes from SR-417.": "Mucho estacionamiento, a minutos de la SR-417.",
    "Limited seating every night": "Cupo limitado todas las noches", "Save your spot and let us pour you something great.": "Aparta tu lugar y déjanos servirte algo increíble.",
    "The Bruder list": "La lista de Bruder", "Get the event lineup every week": "Recibe la programación de eventos cada semana",
    "Trivia, salsa, football and new beers, before anyone else. No spam.": "Trivia, salsa, fútbol americano y cervezas nuevas, antes que nadie. Sin spam.",
    "Email or phone": "Correo o teléfono", "Sign me up": "Suscribirme", "Enter an email or a 10-digit phone number.": "Escribe un correo o un teléfono de 10 dígitos.",
    "You’re on the list.": "Ya estás en la lista.", "The lineup lands every Monday.": "La programación llega cada lunes.", "demo: nothing sent": "demo: no se envió nada",

    /* food page */
    "Food menu": "Menú de comida", "Thirty-one dishes, each with the beer we’d pour next to it. Prices as printed on our menu.": "Treinta y un platos, cada uno con la cerveza que serviríamos al lado. Precios tal como aparecen en nuestro menú.",
    "Call to order": "Llama para pedir", "Tap any dish to order it.": "Toca cualquier plato para pedirlo.",
    "Starters": "Entradas", "From the Grill": "De la parrilla", "Greens, Soup & Dessert": "Ensaladas, sopa y postre", "Burgers": "Hamburguesas",
    "Brick Oven Pizzas": "Pizzas al horno de ladrillo", "Kids": "Niños", "Served with fries or house salad": "Con papas fritas o ensalada de la casa", "8 inches": "8 pulgadas",
    "Beer-battered onion rings, stout sauce.": "Aros de cebolla rebozados en cerveza, salsa stout.",
    "Slow-cooked eggplant over tomato pesto, goat cheese, fresh arugula.": "Berenjena cocida a fuego lento sobre pesto de tomate, queso de cabra y rúcula fresca.",
    "Six wings, celery, carrots, choice of sweet & sour, chimichurri aioli or garlic sauce.": "Seis alitas, apio, zanahoria y salsa a elegir: agridulce, alioli de chimichurri o ajo.",
    "Two empanadas: chicken, beef or mixed, served with ají criollo.": "Dos empanadas de pollo, res o mixtas, con ají criollo.",
    "Green pea hummus, sweet potato mousse, barley, pico de gallo, alfalfa sprout.": "Hummus de arveja, mousse de batata, cebada, pico de gallo y germinado de alfalfa.",
    "Crispy kale and quinoa croquettes with blue cheese cream.": "Croquetas crujientes de kale y quinoa con crema de queso azul.",
    "Roasted herb potatoes.": "Papas asadas a las finas hierbas.",
    "Crispy pork belly, lime, avocado, sweet potato mousse, sweet drop peppers, red onion.": "Panceta de cerdo crujiente, limón, aguacate, mousse de batata, pimientos dulces y cebolla morada.",
    "Roasted potatoes, pesto, vegetables.": "Papas asadas, pesto y vegetales.",
    "Flame-grilled steak with chimichurri, served with mashed potatoes.": "Carne a la llama con chimichurri y puré de papa.",
    "Grilled salmon, roasted garlic olive oil, roasted vegetables, white rice.": "Salmón a la parrilla, aceite de oliva con ajo asado, vegetales asados y arroz blanco.",
    "Churrasco steak, beer-roasted chicken breast, crispy pork belly, sweet plantains, roasted potatoes, salad, chimichurri, Bruder vinaigrette, garlic-cilantro aioli.": "Churrasco, pechuga de pollo asada en cerveza, panceta crujiente, maduros, papas asadas, ensalada, chimichurri, vinagreta Bruder y alioli de ajo y cilantro.",
    "Colombian-style sausage, red wine demi-glace, roasted potatoes.": "Chorizo colombiano, demi-glace de vino tinto y papas asadas.",
    "Beer-marinated chicken quarter, roasted potatoes, sweet plantains.": "Cuarto de pollo marinado en cerveza, papas asadas y maduros.",
    "Spring greens, cherry tomatoes, red onion, sweet peppers, marinated mushrooms, goat cheese, house vinaigrette.": "Mezcla de hojas verdes, tomates cherry, cebolla morada, pimientos dulces, champiñones marinados, queso de cabra y vinagreta de la casa.",
    "Creamy pumpkin soup, herb oil, heavy cream, roasted pumpkin seeds.": "Crema de calabaza, aceite de hierbas, crema de leche y semillas de calabaza tostadas.",
    "Chocolate or carrot.": "De chocolate o de zanahoria.",
    "Blue cheese sauce, onion jam, brioche bun, arugula.": "Salsa de queso azul, mermelada de cebolla, pan brioche y rúcula.",
    "Red onion jam, garlic cilantro aioli, blue cheese, sweet plantains.": "Mermelada de cebolla morada, alioli de ajo y cilantro, queso azul y maduros.",
    "Peppercorn sauce, crispy onions.": "Salsa de pimienta y cebolla crujiente.",
    "Lettuce, tomatoes, applewood bacon, white American cheese, ketchup.": "Lechuga, tomate, tocino ahumado, queso americano blanco y kétchup.",
    "Veggie patty, pickled beets, crispy onions, yellow mustard.": "Medallón vegetal, remolacha encurtida, cebolla crujiente y mostaza.",
    "Crispy chicken breast patty, yellow mustard, coleslaw.": "Pechuga de pollo crujiente, mostaza y ensalada de col.",
    "Sweet plantains, bacon, parmesan.": "Maduros, tocino y parmesano.", "Pineapple, bacon, ham.": "Piña, tocino y jamón.",
    "Tomato, parmesan crisp, basil mayo.": "Tomate, crocante de parmesano y mayonesa de albahaca.", "Pepperoni, mozzarella.": "Pepperoni y mozzarella.",
    "A juicy, bite-sized cheeseburger with crispy fries.": "Una hamburguesa con queso jugosa y pequeña, con papas fritas crujientes.",
    "Golden, crispy chicken strips served with fries.": "Tiras de pollo doradas y crujientes con papas fritas.",
    "A classic, personal-sized cheese pizza.": "Una clásica pizza de queso, tamaño personal.",

    /* beer page */
    "The beer list": "Nuestras cervezas", "Sixteen beers. Sixteen stories.": "Dieciséis cervezas. Dieciséis historias.",
    "German technique, Colombian ingredients. Twelve-ounce pours, priced as printed on our beer menu.": "Técnica alemana, ingredientes colombianos. Vasos de 12 onzas, con los precios de nuestra carta de cervezas.",
    "All 16": "Las 16", "Light": "Ligeras", "Fruity": "Frutales", "Hoppy": "Lupuladas", "Dark": "Oscuras", "Most awarded": "La más premiada", "Awarded": "Premiada",
    "Pair it": "Marídala", "Pick a beer. We’ll set the table.": "Elige una cerveza. Nosotros ponemos la mesa.",
    "Every dish on our menu names its beer. Choose one to see what the kitchen recommends with it.": "Cada plato de nuestro menú tiene su cerveza. Elige una y mira qué recomienda la cocina.",
    "Choose a beer": "Elige una cerveza",
    "Fresh. Tropical. Easy to love.": "Fresca. Tropical. Fácil de querer.", "Our most awarded beer, and the one that introduced thousands of people to Bruder.": "Nuestra cerveza más premiada, la que les presentó Bruder a miles de personas.",
    "Rich. Smooth. Unforgettable.": "Intensa. Suave. Inolvidable.", "South America's first chocolate beer. Chocolate not as an ingredient, but as an experience.": "La primera cerveza de chocolate de Sudamérica. El chocolate no como ingrediente, sino como experiencia.",
    "For coffee lovers. For beer lovers.": "Para amantes del café. Para amantes de la cerveza.", "High-altitude Colombian coffee meets traditional German Schwarzbier technique.": "Café colombiano de altura con la técnica tradicional alemana de la Schwarzbier.",
    "Some places stay with you forever.": "Hay lugares que se quedan contigo para siempre.", "Citrus, coriander and delicate spice. A beer meant to be shared and remembered.": "Cítricos, cilantro y especias suaves. Una cerveza para compartir y recordar.",
    "Great things take time.": "Las grandes cosas toman tiempo.", "Dried plum, caramel and malt. Our most complex beer, and our most rewarding.": "Ciruela pasa, caramelo y malta. Nuestra cerveza más compleja, y la más gratificante.",
    "Simplicity takes mastery.": "La sencillez exige maestría.", "Pure highland water and a centuries-old German method. Crisp, balanced, refreshing.": "Agua pura de montaña y un método alemán centenario. Limpia, equilibrada, refrescante.",
    "The beer that loves food.": "La cerveza que ama la comida.", "Toasted bread, subtle caramel and a remarkably clean finish.": "Pan tostado, un toque de caramelo y un final notablemente limpio.",
    "Balance is our signature.": "El equilibrio es nuestra firma.", "Rich caramel malts and carefully selected hops, working together.": "Maltas acarameladas y lúpulos seleccionados, trabajando juntos.",
    "Fresh botanicals. Timeless English brewing.": "Botánicos frescos. Tradición cervecera inglesa.", "Fresh ginger, mint and spearmint with a crisp, clean finish.": "Jengibre fresco, menta y hierbabuena con un final limpio y fresco.",
    "One fruit. Endless character.": "Una fruta. Carácter sin fin.", "Bright citrus from the tropical Andes, without becoming a sour beer.": "Cítrico vibrante de los Andes tropicales, sin llegar a ser una cerveza ácida.",
    "Two fruits. One harmony.": "Dos frutas. Una armonía.", "Ripe mango meets the delicate aroma of granadilla.": "Mango maduro con el delicado aroma de la granadilla.",
    "Bright, fruity, easy drinking.": "Brillante, frutal y fácil de tomar.", "Sometimes the best beers are simply the easiest to share.": "A veces las mejores cervezas son simplemente las más fáciles de compartir.",
    "Where hops meet fruit.": "Donde el lúpulo se encuentra con la fruta.", "Expressive fruity hops paired with real passion fruit pulp.": "Lúpulos frutales y expresivos con pulpa real de maracuyá.",
    "Born to refresh. Crafted to enjoy.": "Nacida para refrescar. Hecha para disfrutar.", "Light-bodied and crisp, made for slowing down and sharing good company.": "Ligera y fresca, hecha para ir con calma y compartir en buena compañía.",
    "Double the hops. Not the harshness.": "El doble de lúpulo. Sin la aspereza.", "Citrus, floral and resinous aromas with a remarkably smooth profile.": "Aromas cítricos, florales y resinosos con un perfil notablemente suave.",
    "Dark. Deep. Crafted for slow moments.": "Oscura. Profunda. Hecha para momentos sin prisa.", "Layers of dark chocolate, toasted bread, coffee and caramel.": "Capas de chocolate amargo, pan tostado, café y caramelo.",

    /* events */
    "What’s on": "Qué hay", "Events this week": "Eventos de la semana", "Something on, six nights a week. Save a spot in two taps, or just come by.": "Algo pasa, seis noches a la semana. Aparta tu lugar en dos toques, o simplemente ven.",
    "Closed Mondays. Planning something of your own?": "Cerramos los lunes. ¿Planeas algo propio?", "See private events": "Ver eventos privados",
    "Beer Pairing / Golden Oldies Trivia": "Maridaje de cerveza / Trivia de clásicos", "Trivia & Pairing": "Trivia y maridaje",
    "Alternating Tuesdays: a guided beer pairing, or Golden Oldies trivia.": "Martes alternos: maridaje guiado de cerveza o trivia de clásicos.",
    "Family Night": "Noche familiar", "Free mini pizza for kids 12 and under with an adult entrée, and 30% off desserts. Dine-in.": "Mini pizza gratis para niños de 12 años o menos con un plato fuerte de adulto, y 30% de descuento en postres. Para comer aquí.",
    "Salsa Night / Bingo Night": "Noche de salsa / Noche de bingo", "Salsa & Bingo": "Salsa y bingo", "Alternating Thursdays: salsa on the floor, or bingo at the table.": "Jueves alternos: salsa en la pista o bingo en la mesa.",
    "Dinner & Wine": "Cena y vino", "25% off wine from 8:30 to 10 PM.": "25% de descuento en vino de 8:30 a 10 PM.",
    "Saturday Lunch": "Almuerzo de sábado", "Doors at noon. Long tables, cold beer, the full kitchen.": "Abrimos al mediodía. Mesas largas, cerveza fría y la cocina completa.",
    "Football Sunday": "Domingo de fútbol americano", "The games on the big screens from open to close.": "Los partidos en pantalla grande de principio a fin.",
    "Add to calendar": "Agregar al calendario", "Apple or Outlook calendar": "Calendario de Apple u Outlook", "Adds it to the calendar on this phone": "Lo agrega al calendario de este teléfono",
    "Google Calendar": "Google Calendar", "Opens Google Calendar with it filled in": "Abre Google Calendar con todo listo",

    /* private events */
    "Birthdays, team dinners, rehearsal dinners and watch parties, with sixteen house beers and a Latin kitchen.": "Cumpleaños, cenas de equipo, cenas de ensayo y reuniones para ver partidos, con dieciséis cervezas de la casa y cocina latina.",
    "Start an inquiry": "Enviar solicitud", "Three steps to a booked night": "Tres pasos para tu noche reservada", "Tell us the basics": "Cuéntanos lo básico",
    "The date, the headcount and the occasion. It takes about a minute.": "La fecha, cuántos son y la ocasión. Toma un minuto.", "We send options": "Te enviamos opciones",
    "Space and menu ideas come back within one business day.": "Te respondemos con ideas de espacio y menú en un día hábil.", "You show up": "Tú llegas", "The beer is cold and the table is set.": "La cerveza está fría y la mesa está lista.",
    "Birthdays": "Cumpleaños", "Team dinners": "Cenas de equipo", "Rehearsal dinners": "Cenas de ensayo", "Watch parties": "Partidos en grupo", "Holiday parties": "Fiestas de fin de año",
    "guests": "invitados", "sq ft of space": "pies² de espacio", "house beers": "cervezas de la casa",

    /* about */
    "Life is better when shared": "La vida es mejor cuando se comparte", "Around a table. Around unexpected flavors. Around beers worth talking about.": "Alrededor de una mesa. De sabores inesperados. De cervezas que dan de qué hablar.",
    "Two brothers": "Dos hermanos", "“Bruder” means brother": "“Bruder” significa hermano",
    "Bruder was founded by two brothers, both engineers, who set out to honor German brewing tradition with a bold twist: the fruits and flavors of Colombia.": "Bruder fue fundada por dos hermanos, ambos ingenieros, que quisieron honrar la tradición cervecera alemana con un giro audaz: las frutas y los sabores de Colombia.",
    "What started as a small-batch passion project grew into an internationally awarded craft brewery. We call ourselves “recolectores de momentos”, collectors of moments.": "Lo que empezó como un proyecto apasionado de lotes pequeños se convirtió en una cervecería artesanal premiada internacionalmente. Nos llamamos “recolectores de momentos”.",
    "Great beer isn’t just what’s in the glass. It’s what happens around the table.": "La gran cerveza no es solo lo que hay en el vaso. Es lo que pasa alrededor de la mesa.",
    "Our beginning in the U.S.": "Nuestro comienzo en EE. UU.", "Why Oviedo": "Por qué Oviedo",
    "Every story needs a place to begin. Of all the places where Bruder could begin its journey in the United States, we chose Oviedo.": "Toda historia necesita un lugar donde empezar. De todos los lugares donde Bruder podía comenzar su camino en Estados Unidos, elegimos Oviedo.",
    "Not because it was the biggest city. Not because it was the easiest choice. But because great beer belongs in communities where people still know their neighbors, celebrate together, and value genuine connections.": "No porque fuera la ciudad más grande. No porque fuera la opción más fácil. Sino porque la gran cerveza pertenece a comunidades donde la gente todavía conoce a sus vecinos, celebra unida y valora las conexiones genuinas.",
    "We’re proud to call Oviedo home. Thank you for helping write the first chapter of the Bruder story in America.": "Estamos orgullosos de llamar hogar a Oviedo. Gracias por ayudarnos a escribir el primer capítulo de la historia de Bruder en Estados Unidos.",
    "Stories": "Historias", "to share": "para compartir", "Flavors": "Sabores", "to discover": "por descubrir", "People": "Personas", "to remember": "para recordar",
    "international awards": "premios internacionales",

    /* reviews */
    "What Oviedo is saying about the beer, the food and the room.": "Lo que Oviedo dice de la cerveza, la comida y el ambiente.",
    "Been in recently? A review helps your neighbors find us.": "¿Nos visitaste hace poco? Tu reseña ayuda a tus vecinos a encontrarnos.",
    "Review us on Google": "Déjanos una reseña en Google", "Tag @usbruder": "Etiqueta a @usbruder",
    "In the live site this page pulls recent Google reviews automatically.": "En el sitio real, esta página muestra automáticamente las reseñas recientes de Google.",

    /* blog */
    "The Bruder blog": "El blog de Bruder", "Every Bruder beer begins with a story. Sometimes from a place, sometimes from an ingredient.": "Cada cerveza Bruder empieza con una historia. A veces de un lugar, a veces de un ingrediente.",
    "Sample posts written from Bruder’s own beer menu.": "Publicaciones de muestra escritas a partir de la carta de cervezas de Bruder.",
    "Villa de Leyva: the beer named after a town square": "Villa de Leyva: la cerveza que lleva el nombre de una plaza",
    "The story behind Bruder's Villa de Leyva witbier, inspired by one of Colombia's most remarkable colonial towns.": "La historia detrás de la witbier Villa de Leyva de Bruder, inspirada en uno de los pueblos coloniales más bonitos de Colombia.",
    "South America's first chocolate beer": "La primera cerveza de chocolate de Sudamérica",
    "How Bruder Chocolate treats Latin American cacao: not as an ingredient, but as an experience.": "Cómo Bruder Chocolate trata el cacao latinoamericano: no como ingrediente, sino como experiencia.",
    "What is a Radler? A ride worth sharing": "¿Qué es una Radler? Un paseo para compartir",
    "Radler is German for cyclist. Here is where the style comes from and how Bruder brews it with mandarin lemon and cardamom.": "Radler significa ciclista en alemán. Aquí te contamos de dónde viene el estilo y cómo Bruder la elabora con limón mandarino y cardamomo.",
    "The numbers": "Los números", "What to eat with it": "Con qué comerla",
    "Some places stay with you forever. Villa de Leyva is one of them: a town known for its timeless beauty, its historic architecture and one of the largest town squares in the Americas. It is a place where people gather, conversations last longer and life moves at a different pace.": "Hay lugares que se quedan contigo para siempre. Villa de Leyva es uno de ellos: un pueblo conocido por su belleza atemporal, su arquitectura histórica y una de las plazas más grandes de América. Es un lugar donde la gente se reúne, las conversaciones duran más y la vida va a otro ritmo.",
    "A beer meant to be shared, and remembered.": "Una cerveza para compartir, y para recordar.",
    "Our Villa de Leyva is a refreshing Belgian-style wheat beer. Citrus, coriander and delicate spice notes come together in a bright, approachable and beautifully balanced glass. It is brewed with malted barley, malted wheat, hops, coriander seed and orange peel.": "Nuestra Villa de Leyva es una refrescante cerveza de trigo estilo belga. Notas cítricas, de cilantro y especias suaves se unen en un vaso brillante, amable y muy equilibrado. Se elabora con cebada malteada, trigo malteado, lúpulo, semilla de cilantro y cáscara de naranja.",
    "5.0% ABV, 13 IBU, light to medium body. $6.50 for a 12 oz pour.": "5.0% ABV, 13 IBU, cuerpo ligero a medio. $6.50 el vaso de 12 oz.",
    "It is the beer our kitchen reaches for most. The menu pairs it with the Colombian empanadas, the garlic salmon, the kale and quinoa croquettes and the Bruder salad, among others.": "Es la cerveza que más usa nuestra cocina. El menú la marida con las empanadas colombianas, el salmón al ajo, las croquetas de kale y quinoa y la ensalada Bruder, entre otros.",
    "Latin America produces some of the world's most celebrated cacao varieties, prized for their complex aromas and exceptional flavor. Bruder Chocolate was created to honor those ingredients, using brewing techniques designed to preserve their natural character.": "América Latina produce algunas de las variedades de cacao más celebradas del mundo, valoradas por sus aromas complejos y su sabor excepcional. Bruder Chocolate nació para honrar esos ingredientes, con técnicas cerveceras pensadas para conservar su carácter natural.",
    "It is where one of the world's finest cacao origins meets the depth of a dark ale. Premium Latin American cacao and roasted malts deliver notes of chocolate, caramel and wood, balanced by a smooth, semi-dry finish. The ingredients are pilsner malt, roasted malts, chocolate malt, hops, cocoa and yeast.": "Es donde uno de los mejores orígenes de cacao del mundo se encuentra con la profundidad de una ale oscura. Cacao latinoamericano premium y maltas tostadas aportan notas de chocolate, caramelo y madera, equilibradas por un final suave y semiseco. Sus ingredientes son malta pilsner, maltas tostadas, malta chocolate, lúpulo, cacao y levadura.",
    "8.5% ABV, 38 IBU, medium body. $7.90 for a 12 oz pour. Awarded at the World Beer Awards and the European Beer Challenge, both in London.": "8.5% ABV, 38 IBU, cuerpo medio. $7.90 el vaso de 12 oz. Premiada en los World Beer Awards y en el European Beer Challenge, ambos en Londres.",
    "Our menu pairs it with the Drunken Sausage: Colombian-style sausage, red wine demi-glace and roasted potatoes.": "Nuestro menú la marida con el Drunken Sausage: chorizo colombiano, demi-glace de vino tinto y papas asadas.",
    "Some beer styles carry a story with them. Radler, the German word for cyclist, was created as a light, refreshing beer to enjoy after long rides and warm afternoons.": "Algunos estilos de cerveza traen su propia historia. La Radler, palabra alemana para ciclista, se creó como una cerveza ligera y refrescante para disfrutar después de largos paseos y tardes calurosas.",
    "Bruder builds on that tradition by pairing crisp beer with vibrant mandarin lemon and a delicate touch of cardamom. The result is light-bodied, crisp and remarkably refreshing: a beer made for slowing down, sharing good company and enjoying another sip.": "Bruder toma esa tradición y combina una cerveza fresca con limón mandarino vibrante y un toque delicado de cardamomo. El resultado es ligero, fresco y muy refrescante: una cerveza para ir con calma, compartir en buena compañía y darle otro sorbo.",
    "2.5% ABV, 11 IBU, very light body. It is the lightest beer on our list. $6.50 for a 12 oz pour.": "2.5% ABV, 11 IBU, cuerpo muy ligero. Es la cerveza más ligera de nuestra carta. $6.50 el vaso de 12 oz.",
    "The menu pairs it with the Hawaiian pizza: pineapple, bacon and ham from the brick oven.": "El menú la marida con la pizza hawaiana: piña, tocino y jamón del horno de ladrillo.",

    /* visit */
    "Hours": "Horario", "Find us": "Encuéntranos", "Open in Maps": "Abrir en Mapas", "Inside Oviedo Mall, minutes from SR-417, with plenty of parking.": "Dentro de Oviedo Mall, a minutos de la SR-417, con mucho estacionamiento.",

    /* reviews themselves stay in the guest's own words (English) */

    /* booking popups */
    "Bruder Brewery & Kitchen": "Bruder Brewery & Kitchen",
    "Pick a day and time. For parties of 10 or more, use the private events form.": "Elige día y hora. Para grupos de 10 o más, usa el formulario de eventos privados.",
    "Date": "Fecha", "Party size": "Personas", "Time": "Hora", "Name": "Nombre", "Phone": "Teléfono", "Email": "Correo",
    "Anything we should know? (optional)": "¿Algo que debamos saber? (opcional)", "High chair, birthday, patio…": "Silla para bebé, cumpleaños, terraza…",
    "Request this table": "Solicitar esta mesa",
    "Demo flow: nothing is sent. In the live site this goes straight to the host stand by text and email, or into the booking system Bruder already uses.": "Flujo de demo: no se envía nada. En el sitio real esto llega directo a la recepción por mensaje y correo, o al sistema de reservas que Bruder ya usa.",
    "How many of you?": "¿Cuántos son?", "Save my spot": "Apartar mi lugar",
    "Plan a private event": "Planea un evento privado", "Birthdays, team dinners, celebrations. Tell us the basics and we'll come back with options.": "Cumpleaños, cenas de equipo, celebraciones. Cuéntanos lo básico y te enviamos opciones.",
    "Occasion": "Ocasión", "Birthday": "Cumpleaños", "Company or team event": "Evento de empresa o equipo", "Rehearsal dinner": "Cena de ensayo", "Holiday party": "Fiesta de fin de año", "Something else": "Otra cosa",
    "Guests": "Invitados", "Preferred date": "Fecha preferida", "Start time": "Hora de inicio", "Lunch (12–3 PM)": "Almuerzo (12–3 PM)", "Afternoon (3–6 PM)": "Tarde (3–6 PM)", "Evening (6–10 PM)": "Noche (6–10 PM)",
    "Tell us about the event": "Cuéntanos sobre el evento", "Budget, food and drink ideas, anything special": "Presupuesto, ideas de comida y bebida, algo especial",
    "Send my inquiry": "Enviar solicitud", "Inquiry received": "Solicitud recibida", "You’re on the list": "Ya estás en la lista", "Done": "Listo",
    "Demo flow: nothing was sent.": "Flujo de demo: no se envió nada.", "This request now shows in the": "Esta solicitud ahora aparece en la", "owner view": "vista del dueño",
    "Pick a time to continue.": "Elige una hora para continuar.", "Please enter a valid email.": "Escribe un correo válido.",
    "We’re closed that day. Pick another date.": "Ese día cerramos. Elige otra fecha.",

    /* order popup */
    "Bruder kitchen": "Cocina Bruder", "Bruder beer": "Cerveza Bruder", "Pickup": "Para recoger", "Delivery": "A domicilio",
    "Order on Toast": "Pedir en Toast", "Order this on Toast": "Pedir esto en Toast",
    "Bruder’s own online ordering · no fees · ready in about 15 min": "El sistema de pedidos de Bruder · sin cargos · listo en unos 15 min",
    "Delivered from Bruder": "Entregado desde Bruder", "Opens Bruder’s Toast page on this item.": "Abre la página de Bruder en Toast en este plato.",
    "photo shows the full-size dish": "la foto muestra el plato tamaño completo",

    /* quiz */
    "What sounds good right now?": "¿Qué se te antoja ahora?", "Light & crisp": "Ligera y fresca", "Fruity & tropical": "Frutal y tropical", "Hoppy & bright": "Lupulada y brillante", "Dark & rich": "Oscura e intensa",
    "How strong?": "¿Qué tan fuerte?", "Easy-going (under 5.5%)": "Suave (menos de 5.5%)", "In the middle": "Intermedia", "Bold (7% and up)": "Fuerte (7% o más)",
    "Drinking it with…": "La vas a tomar con…", "Just the beer": "Solo la cerveza", "Your beer": "Tu cerveza", "Goes great with": "Va genial con", "or": "o",
    "Order it": "Pedirla", "Try again": "Intentar de nuevo",

    /* gift cards */
    "Give a night at Bruder": "Regala una noche en Bruder", "Good for beer, food and everything in between. The easiest gift for anyone in Oviedo.": "Sirve para cerveza, comida y todo lo demás. El regalo más fácil para cualquiera en Oviedo.",
    "Buy a gift card online": "Comprar tarjeta de regalo en línea", "Through Bruder’s Toast page · sent by email": "En la página de Bruder en Toast · se envía por correo", "Or pick one up at the bar": "O cómprala en la barra",

    /* confirm tags */
    "confirm: Sun close": "confirmar: cierre del domingo", "confirm: blog plan": "confirmar: plan del blog", "confirm: count": "confirmar: cantidad", "confirm: founder names": "confirmar: nombres de los fundadores",
    "confirm: gift card link": "confirmar: enlace de tarjetas de regalo", "confirm: live rating": "confirmar: calificación actual", "confirm: minimum": "confirmar: mínimo",
    "confirm: permission to quote": "confirmar: permiso para citar", "confirm: price": "confirmar: precio", "confirm: response time": "confirmar: tiempo de respuesta",
    "confirm: schedule": "confirmar: horario de eventos", "confirm: time": "confirmar: hora", "confirm: ordering link": "confirmar: enlace de pedidos"
  };
  var PARTS = { /* pieces of "a · b · c" lines */
    "Tropical fruit ale": "Ale de frutas tropicales", "Dark ale with Latin American cacao": "Ale oscura con cacao latinoamericano", "Schwarzbier with Colombian coffee": "Schwarzbier con café colombiano",
    "Plum-flavored British ale": "Ale británica con ciruela", "Pilsner lager style, triple decoction": "Estilo pilsner lager, triple decocción", "Vienna lager": "Lager Vienna",
    "English IPA": "IPA inglesa", "English botanical ale": "Ale botánica inglesa", "Summer ale": "Ale de verano", "Fruited American wheat ale": "Ale de trigo americana con fruta",
    "Passion fruit IPA": "IPA de maracuyá", "Radler with mandarin lemon and cardamom": "Radler con limón mandarino y cardamomo", "Imperial stout": "Stout imperial", "India pale ale": "India pale ale",
    "Next up": "Lo próximo", "Starters": "Entradas", "From the Grill": "De la parrilla", "Greens, Soup & Dessert": "Ensaladas, sopa y postre", "Burgers": "Hamburguesas",
    "Brick Oven Pizzas": "Pizzas al horno de ladrillo", "Kids": "Niños", "Mon": "lun", "Tue": "mar", "Wed": "mié", "Thu": "jue", "Fri": "vie", "Sat": "sáb", "Sun": "dom"
  };
  var FIELD = { name: "tu nombre", phone: "tu teléfono", email: "tu correo", date: "la fecha", "preferred date": "la fecha", guests: "los invitados", "tell us about the event": "los detalles del evento" };
  function part(x) { return ES[x] || PARTS[x] || x; }
  var RULES = [
    [/^Open now · until (.+)$/, function (m) { return "Abierto ahora · hasta las " + m[1]; }],
    [/^Opens today at (.+)$/, function (m) { return "Abre hoy a las " + m[1]; }],
    [/^Closed · opens tomorrow at (.+)$/, function (m) { return "Cerrado · abre mañana a las " + m[1]; }],
    [/^Closed · opens (\w+) at (.+)$/, function (m) { return "Cerrado · abre el " + (ES[m[1]] || m[1]).toLowerCase() + " a las " + m[2]; }],
    [/^Goes with: (.+?)(?: and (\d+) more)?$/, function (m) { return "Va bien con: " + m[1] + (m[2] ? " y " + m[2] + " más" : ""); }],
    [/^and (\d+) more on the food page$/, function (m) { return "y " + m[1] + " más en el menú de comida"; }],
    [/^Order (.+)$/, function (m) { return "Pedir " + m[1]; }],
    [/^Opens Bruder’s menu on that app\. Find (.+) there\. Rather call\?$/, function (m) { return "Abre el menú de Bruder en esa app. Busca " + m[1] + " ahí. ¿Prefieres llamar?"; }],
    [/^Rather call\?$/, function () { return "¿Prefieres llamar?"; }],
    [/^Find your beer · (\d) \/ 3$/, function (m) { return "Encuentra tu cerveza · " + m[1] + " / 3"; }],
    [/^Table for (\d+) · (.+) at (.+)$/, function (m) { return "Mesa para " + m[1] + " · " + m[2] + " a las " + m[3]; }],
    [/^(\d+) spots? · (.+)$/, function (m) { return m[1] + (m[1] === "1" ? " lugar · " : " lugares · ") + m[2].split(" · ").map(part).join(" · "); }],
    [/^(.+) for (\d+) · (.+)$/, function (m) { return part(m[1]) + " para " + m[2] + " · " + m[3]; }],
    [/^Thanks, ([^.]+)\. A confirmation text would go to (.+)\.$/, function (m) { return "Gracias, " + m[1] + ". Te llegaría un mensaje de confirmación al " + m[2] + "."; }],
    [/^Thanks, ([^.]+)\. An events lead would reply within one business day\.$/, function (m) { return "Gracias, " + m[1] + ". Un encargado de eventos te respondería en un día hábil."; }],
    [/^Please fill in (.+)\.$/, function (m) { return "Completa " + (FIELD[m[1]] || m[1]) + "."; }],
    [/^(.+) \(photo shows the full-size dish\)$/, function (m) { return m[1] + " (la foto muestra el plato tamaño completo)"; }],
    [/^Bruder (.+) bottle and glass$/, function (m) { return "Botella y vaso de Bruder " + m[1]; }]
  ];
  function tr(raw) {
    var t = raw.replace(/\s+/g, " ").trim(); if (!t) return null;
    if (ES[t] !== undefined) return ES[t];
    for (var i = 0; i < RULES.length; i++) { var m = t.match(RULES[i][0]); if (m) return RULES[i][1](m); }
    if (t.indexOf(" · ") > 0) { var ps = t.split(" · "), out = ps.map(part); if (out.join() !== ps.join()) return out.join(" · "); }
    return null;
  }
  function doText(n) {
    var v = n.nodeValue, r = tr(v); if (r === null || r === v.trim()) return;
    var lead = v.match(/^\s*/)[0], tail = v.match(/\s*$/)[0]; n.nodeValue = lead + r + tail;
  }
  var ATTR = ["placeholder", "aria-label", "title", "alt"];
  function doEl(el) {
    ATTR.forEach(function (a) { var v = el.getAttribute && el.getAttribute(a); if (v) { var r = tr(v); if (r !== null && r !== v) el.setAttribute(a, r); } });
  }
  function walk(root) {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(root.tagName)) return;
    doEl(root); root.querySelectorAll && [].forEach.call(root.querySelectorAll("*"), doEl);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), n, list = [];
    while ((n = w.nextNode())) { if (!/^(SCRIPT|STYLE)$/.test(n.parentNode.tagName)) list.push(n); }
    list.forEach(doText);
  }
  window.BLANG.t = function (s) { var r = tr(s); return r === null ? s : r; };
  function title() { var r = tr(document.title); if (r) document.title = r; }
  document.addEventListener("DOMContentLoaded", function () {
    walk(document.body); title();
    new MutationObserver(function (ms) {
      ms.forEach(function (m) {
        if (m.type === "characterData") doText(m.target);
        else if (m.type === "attributes") doEl(m.target);
        else [].forEach.call(m.addedNodes, walk);
      });
      title();
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTR });
    new MutationObserver(title).observe(document.querySelector("title") || document.head, { childList: true, subtree: true, characterData: true });
  });
})();
