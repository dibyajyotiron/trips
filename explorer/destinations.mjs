// Local planning estimates. No entries represent live quotes, flight schedules,
// visa eligibility, operating hours or confirmed bookings. Coordinates locate
// the city or island on the globe. IDs identify the usual gateway airport.
const entry = {
  Thailand: 'https://www.thaievisa.go.th/',
  Indonesia: 'https://www.indonesia.travel/gb/en/general-information/visa-immigration',
  Malaysia: 'https://www.imi.gov.my/index.php/en/main-services/visa/visa-requirement-by-country/',
  Singapore: 'https://www.ica.gov.sg/information-and-e-services/entry-and-departure/entering-singapore/visa-guidelines',
  Vietnam: 'https://evisa.gov.vn/',
  Japan: 'https://www.mofa.go.jp/j_info/visit/visa/index.html',
  UAE: 'https://u.ae/en/information-and-services/visa-and-emirates-id/visit-visas/tourist-visa',
  Seychelles: 'https://mfa.gov.sc/travelling-to-seychelles/',
  Maldives: 'https://www.immigration.gov.mv/visa/tourist-visa',
  Türkiye: 'https://www.evisa.gov.tr/en/',
  'Sri Lanka': 'https://eta.gov.lk/slvisa/',
  Greece: 'https://www.mfa.gr/en/services/visas-for-foreigners-traveling-to-greece/',
  Nepal: 'https://immigration.gov.np/visa-fees-and-documents',
  Oman: 'https://www.fm.gov.om/en/visitors/entry-visas/',
  Cambodia: 'https://www.immigration.gov.kh/',
  'Hong Kong SAR': 'https://www.immd.gov.hk/eng/services/visas/visit_transit.html',
  'South Korea': 'https://www.visa.go.kr/main.do',
  Georgia: 'https://www.evisa.gov.ge/GeoVisa/',
  France: 'https://france-visas.gouv.fr/en/',
  Italy: 'https://vistoperitalia.esteri.it/?lang=en_EN',
  'United Kingdom': 'https://www.gov.uk/check-uk-visa',
  Australia: 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-finder/visit',
}

const destinations = new Map()
// Baseline inputs in INR are adjustable assumptions for the comparison model.
// room per night, food per day per adult, local travel per day per adult, flight cost factor.
// Each plan groups nearby stops together. Day excursions need a separate price check.
function place(id, name, country, lat, lng, tags, months, rates, good, bad, base, welcome, days) {
  destinations.set(id, {days, welcome})
  return {
    id, name, country, lat, lng, tags, months, rates, good, bad, base,
    sights: [welcome, ...days.flatMap(([, a, b]) => [a,b])].filter(Boolean).slice(0,10),
    visaUrl: entry[country] ?? null,
  }
}

export const cities = [
  place('BKK','Bangkok','Thailand',13.756,100.502,
    ['Food','City life','Culture','Nightlife'],[11,12,1,2],[4100,1250,650,0.85],
    'Temple ferries by day, Chinatown food stalls after dark.',
    'Traffic eats into short stays. Pick a hotel near rail or the river.',
    'Silom','Lumphini Park',[
      ['Temples on the river','Wat Pho','Wat Arun','See the reclining Buddha at @.','Cross the river to see the porcelain mosaics at @.'],
      ['Canals and the old capital','Grand Palace','Tha Maharaj','Check the dress code before visiting the @.','Stop for a riverside lunch at @.'],
      ['Chinatown on foot','Talat Noi','Yaowarat Road','Photograph the shophouses of @.','Sample a few street-food stalls along @.'],
      ['Modern Thai art','Jim Thompson House','Bangkok Art and Culture Centre','Explore Thai silk and teak architecture at the @.','Check the exhibitions at the @ before going.'],
      ['A day in Ayutthaya','Wat Mahathat, Ayutthaya','Wat Chaiwatthanaram','Make an early start for the ruins of @.','Finish by the river at @ before returning to Bangkok.'],
      ['The creative district','River City Bangkok','Charoen Krung Road','Start with the galleries at @.','Follow @ for cafés and a neighbourhood dinner.'],
    ]),
  place('DPS','Bali','Indonesia',-8.506,115.262,
    ['Beaches','Nature','Culture','Nightlife'],[4,5,6,7,8,9],[5300,1450,1100,1.12],
    'Pair Ubud’s rice terraces with a few nights near the coast.',
    'Slow roads make cross-island day trips tiring. Split your stay.',
    'Ubud','Ubud Palace',[
      ['Ubud on foot','Campuhan Ridge Walk','Saraswati Temple, Ubud','Walk the @ trail in the cool morning.','Look for the lotus pond at @.'],
      ['Terraces and water temples','Tegallalang Rice Terrace','Tirta Empul','Visit @ before the afternoon heat.','Follow the temple’s visitor guidelines at @.'],
      ['The Ubud art trail','Agung Rai Museum of Art','Goa Gajah','Explore Balinese painting at the @.','See the stone carvings at @.'],
      ['Move to the coast','Sanur Beach','Sindhu Night Market','Check in near @, then walk along the waterfront.','Choose dinner from the stalls at @.'],
      ['South coast sunset','Padang Padang Beach','Uluwatu Temple','Allow time for the steps down to @.','Arrive before sunset for the cliff views at @.'],
      ['An easy beach day','Nusa Dua Beach','Waterblow, Nusa Dua','Keep a free morning for @.','Check local access before walking to @.'],
    ]),
  place('KUL','Kuala Lumpur','Malaysia',3.139,101.687,
    ['City life','Food','Culture','Nightlife'],[1,2,6,7,8],[4100,1150,600,0.88],
    'Stay by the towers and eat your way through the night markets.',
    'Afternoon downpours can interrupt walks between neighbourhoods.',
    'Bukit Bintang','Jalan Alor',[
      ['The skyline','Petronas Twin Towers','KLCC Park','Reserve a viewing slot at the @ if you want to go up.','Walk the lakeside paths in @ at dusk.'],
      ['Old Kuala Lumpur','Merdeka Square','Central Market Kuala Lumpur','Look for the historic buildings around @.','Browse craft stalls and stop for lunch at @.'],
      ['Caves and courtyards','Batu Caves','Thean Hou Temple','Climb the steps at @ before the heat builds.','Leave time for the courtyards of @.'],
      ['Gardens and galleries','Perdana Botanical Gardens','Islamic Arts Museum Malaysia','Start on the shaded paths at @.','Cool off among architectural models at @.'],
      ['A day in Putrajaya','Putra Mosque','Putrajaya Lake','Check visitor access at @ before the trip.','Walk by @ and look back towards the dome.'],
      ['Backstreets and hawker stalls','Kwai Chai Hong','Petaling Street','Find the murals in @.','Try a snack crawl around @.'],
    ]),
  place('SIN','Singapore','Singapore',1.29,103.852,
    ['City life','Food','Culture','Nature'],[1,2,3,4,7],[10200,1750,750,0.9],
    'Hawker centres and gardens are easy to combine by train.',
    'Hotel rooms can take up most of the budget for a longer trip.',
    'Bugis','Kampong Glam',[
      ['Marina Bay lights','Gardens by the Bay','Marina Bay waterfront','Choose a conservatory or explore the outdoor paths at @.','Walk the @ to see the skyline after dark.'],
      ['Shophouses and lunch','Buddha Tooth Relic Temple','Maxwell Food Centre','Visit the galleries at the @.','Compare hawker stalls at @ over lunch.'],
      ['The river walk','National Gallery Singapore','Boat Quay','Choose a collection to explore at @.','Walk downstream for dinner around @.'],
      ['A day on Sentosa','Fort Siloso','Siloso Beach','Trace the coastal defences at @.','Leave the afternoon open for @.'],
      ['The green side','Singapore Botanic Gardens','Dempsey Hill','Spend the cooler hours on the garden paths at @.','Stop for a late lunch on @.'],
      ['Little India on foot','Tekka Centre','Sri Veeramakaliamman Temple','Try breakfast at @.','Take in the colourful façade of @.'],
    ]),
  place('DAD','Da Nang','Vietnam',16.054,108.202,
    ['Beaches','Nature','Food'],[2,3,4,5,6,7],[3200,1050,700,1.02],
    'Base yourself by the beach and visit Hội An for the lanterns.',
    'Storms can disrupt the coast in autumn. Allow time for a connection.',
    'An Thượng','My Khe Beach',[
      ['Caves and the coast','Marble Mountains','Non Nuoc Beach','Go early for the caves and steps at the @.','Have a slow afternoon at @.'],
      ['A day in Hội An','Japanese Covered Bridge, Hội An','Hội An Ancient Town','Visit the @ in the old town.','Stay for a lantern-lit walk through @.'],
      ['The Sơn Trà peninsula','Linh Ung Pagoda, Sơn Trà','Man Thai Beach','Visit @ for a view across the bay.','Stop by @ on the way back to town.'],
      ['Markets and bridges','Han Market','Dragon Bridge, Da Nang','Try a noodle breakfast near @.','Walk the waterfront to the @ at dusk.'],
      ['A look at Champa','Da Nang Museum of Cham Sculpture','Han River promenade, Da Nang','Explore the stone sculptures at the @.','Choose a riverside café along the @.'],
      ['A day beyond the city','Hải Vân Pass','Lăng Cô Beach','Arrange a driver for the scenery on @.','Stop for lunch near @ before returning.'],
    ]),
  place('HKT','Phuket','Thailand',7.881,98.392,
    ['Beaches','Nature','Nightlife'],[11,12,1,2,3],[4900,1350,950,1.01],
    'Mix quiet coves, island excursions and an old town full of cafés.',
    'Beach transfers add up. Boat excursions depend on sea conditions.',
    'Kata','Kata Beach',[
      ['Southern viewpoints','Karon Viewpoint','Nai Harn Beach','Start with a panorama from @.','Spend the quieter part of the day around @.'],
      ['Colourful shophouses','Thalang Road, Phuket','Phuket Thai Hua Museum','Look for colourful shophouses along @.','Learn about the old town at the @.'],
      ['The west coast','Karon Beach','Patong Beach','Leave a free morning for @.','Move north for the cafés and evening scene at @.'],
      ['Chalong and Rawai','Wat Chalong','Rawai Beach','Explore the grounds at @.','Compare seafood menus around @.'],
      ['A quieter stretch of sand','Bang Tao Beach','Surin Beach','Take a long walk along @.','Choose a spot for sunset at @.'],
      ['A sunset picnic','Yanui Beach','Promthep Cape','Start with a picnic close to @.','Head up to @ for sunset.'],
    ]),
  place('HND','Tokyo','Japan',35.68,139.761,
    ['Culture','City life','Food','Nightlife'],[3,4,5,10,11],[10100,2300,1150,1.05],
    'Explore a different neighbourhood each day on a dense rail network.',
    'Long station transfers and small rooms reward a carefully chosen base.',
    'Asakusa','Sumida Park',[
      ['Old Tokyo','Sensō-ji','Tokyo Skytree','Reach @ before the main crowds.','Cross the river for views from @.'],
      ['Harajuku to Shibuya','Meiji Jingu','Shibuya Crossing','Walk the forested approach to @.','Explore the back streets near @.'],
      ['Museums and markets','Tokyo National Museum','Ameyoko','Pick a gallery at the @ in Ueno.','Stop for street snacks on @.'],
      ['Shinjuku lights','Shinjuku Gyoen','Omoide Yokocho','Take a slow walk through @.','Look for a small dinner counter on @.'],
      ['Tokyo Bay','Tsukiji Outer Market','Hama-rikyu Gardens','Try breakfast at @.','Pause for tea at @.'],
      ['A day in Kamakura','Kōtoku-in','Hasedera, Kamakura','Visit the Great Buddha at @.','Take in the coastal views at @.'],
    ]),
  place('DXB','Dubai','UAE',25.205,55.271,
    ['City life','Beaches','Food','Nightlife'],[11,12,1,2,3],[8300,2100,1200,0.93],
    'Winter evenings work well for beach walks and waterfront dining.',
    'Attractions are spread out and taxis can stretch your budget.',
    'Dubai Marina','Marina Walk, Dubai',[
      ['The old trading port','Al Fahidi Historical Neighbourhood','Dubai Spice Souk','Walk the wind-tower lanes of @.','Take an abra across the creek to @.'],
      ['Downtown skyline','Burj Khalifa','Dubai Mall','Compare ticket times for the @ before going.','Spend the evening by the waterfront at @.'],
      ['By the Gulf','JBR Beach','Bluewaters Island','Keep the morning open for @.','Walk across to @ and look back at the skyline.'],
      ['Design and art','Alserkal Avenue','Kite Beach','Browse contemporary galleries on @.','Head to @ for a walk at dusk.'],
      ['The creek','Al Shindagha Museum','Al Seef','Trace the city’s trading history at @.','Follow the creek to @ for dinner.'],
      ['Palm views','The View at The Palm','Palm West Beach','Reserve a viewing slot at @.','Find a seaside table along @.'],
    ]),
  place('SEZ','Seychelles','Seychelles',-4.62,55.453,
    ['Beaches','Nature'],[4,5,10,11],[11800,2900,1900,1.4],
    'Mahé combines mountain trails with turquoise bays in a small area.',
    'Island hops need extra ferry money. This estimate stays on Mahé.',
    'Beau Vallon','Beau Vallon Beach',[
      ['Victoria on foot','Victoria Clock Tower, Mahé','Seychelles National Botanical Gardens','Start in the town centre by @.','Follow the shade under the palms at the @.'],
      ['West coast coves','Port Launay Beach','Anse L’Islette','Walk along the bay at @.','Stay on the west coast for @.'],
      ['South coast beaches','Anse Intendance','Takamaka Beach','Plan a shore walk at @.','Have lunch by @ and check conditions locally.'],
      ['Mornings in the hills','Mission Lodge Lookout','Seychelles Tea Factory','Take in the hills from @.','Check opening times before continuing to @.'],
      ['Gardens and craft','Jardin du Roi Spice Garden','Domaine de Val des Prés','Try to arrange a guided walk at @.','Look for local crafts at @.'],
      ['A slow coastal day','Anse Royale','Anse Forbans','Explore the waterfront at @.','Head down the coast to @ for a quiet afternoon.'],
    ]),
  place('MLE','Maldives','Maldives',4.175,73.51,
    ['Beaches','Nature'],[1,2,3,4],[7800,2200,1650,1.16],
    'Stay on a local island for easy access to lagoons and boat trips.',
    'Resort and seaplane prices are outside this guesthouse estimate.',
    'Hulhumalé','Hulhumalé Beach',[
      ['A day in Malé','Sultan Park, Malé','Malé Fish Market','Start a walking loop at @.','Look for the harbour activity near @.'],
      ['A morning by the lagoon','Hulhumalé Central Park','Hulhumalé Eastern Beach','Take an early walk through @.','Relax by the water at @.'],
      ['A guided island excursion','Maafushi Island','Maafushi Bikini Beach','Check return boat times before heading to @.','Follow posted beach rules at @.'],
      ['Island history','Maldives National Museum','Republic Square, Malé','Check exhibition hours at the @.','Walk to the waterfront via @.'],
      ['A short ferry ride','Villingili Ferry Terminal, Malé','Villimalé Beach','Confirm the local ferry schedule at @.','Take an easy walk near @ before the return crossing.'],
      ['An easy afternoon','Rasfannu Beach','Artificial Beach, Malé','Start by the seafront at @.','Explore the other side of the island near @.'],
    ]),
  place('IST','Istanbul','Türkiye',41.008,28.978,
    ['Culture','Food','City life','Nightlife'],[4,5,6,9,10],[6900,1950,850,1.07],
    'Ferries link historic quarters with the cafés of the Asian side.',
    'Ticketed monuments can get expensive and queues build quickly.',
    'Sultanahmet','Hippodrome of Constantinople',[
      ['Sultanahmet landmarks','Hagia Sophia','Blue Mosque, Istanbul','Check visitor access and dress rules at @.','Walk across the square to the @ outside prayer times.'],
      ['Palace gardens','Topkapı Palace','Gülhane Park','Choose the sections you want to see at @.','Have a tea break in @.'],
      ['The markets','Grand Bazaar, Istanbul','Spice Bazaar, Istanbul','Explore a few aisles of the @.','Continue downhill for sweets and spices at the @.'],
      ['Across the Bosphorus','Kadıköy Market','Moda waterfront','Take a ferry to explore @.','Head towards the @ for a walk before dinner.'],
      ['Galata walks','Galata Tower','İstiklal Avenue','Start in the lanes below @.','Follow @ for cafés and side streets.'],
      ['Along the strait','Dolmabahçe Palace','Ortaköy Square','Allow time for a visit to @.','Continue along the water for a snack at @.'],
    ]),
  place('SGN','Ho Chi Minh City','Vietnam',10.777,106.696,
    ['Food','Culture','Nightlife','City life'],[12,1,2,3],[3400,1100,650,1.02],
    'Coffee stops, neighbourhood markets and late dinners fit a modest budget.',
    'Heavy traffic makes crossing the city slow at peak times.',
    'District 1','Nguyễn Huệ Walking Street',[
      ['Landmarks of District 1','Independence Palace','Saigon Central Post Office','Walk through the period rooms of @.','See the vaulted interior of @.'],
      ['Cafés and galleries','Ho Chi Minh City Museum of Fine Arts','Bến Thành Market','Browse the collection at the @.','Stop at @ for a late lunch.'],
      ['Historic Chợ Lớn','Thiên Hậu Temple','Bình Tây Market','Take in the incense coils at @.','Explore the market buildings around @.'],
      ['A day of history','War Remnants Museum','Turtle Lake, Ho Chi Minh City','Allow a quiet morning for the @.','Pause at a café near @.'],
      ['Across the river','Thủ Thiêm River Park','Saigon Waterbus Bạch Đằng Station','See the skyline from @.','Check boat times for @ before heading back.'],
      ['Hidden courtyards','Jade Emperor Pagoda','Tân Định Market','Explore the courtyards of the @.','Try local snacks around @.'],
    ]),
  place('CMB','Colombo','Sri Lanka',6.927,79.861,
    ['Food','Culture','Beaches'],[1,2,3,12],[4600,1300,850,1.02],
    'Walk the seafront, try hoppers and take a train down the coast.',
    'The airport is outside the city. Keep the last day light.',
    'Kollupitiya','Galle Face Green',[
      ['Pettah on foot','Pettah Market','Dutch Hospital, Colombo','Visit @ while the stalls are busy.','Pause for a meal at the @.'],
      ['Gardens and galleries','Colombo National Museum','Viharamahadevi Park','Explore island history at the @.','Take a shaded walk through @.'],
      ['A day in Galle','Galle Fort','Galle Lighthouse','Depart early to walk the ramparts of @.','Visit @ and leave time for the return train.'],
      ['By the lake','Gangaramaya Temple','Seema Malaka','Start with the collections at @.','Walk by the lake to @.'],
      ['A beach afternoon','Mount Lavinia Beach','Dehiwala Beach','Take a slow morning by @.','Follow the coast to @ for a local lunch.'],
      ['Cinnamon Gardens','Independence Memorial Hall','Arcade Independence Square','Explore the colonnade of @.','Stop for refreshments at @.'],
    ]),
  place('ATH','Athens','Greece',37.984,23.728,
    ['Culture','Food','City life'],[4,5,6,9,10],[8400,2600,950,1.04],
    'Walk between ancient sites and neighbourhood tavernas.',
    'High summer can be hot on exposed ruins. Islands cost extra.',
    'Plaka','Anafiotika',[
      ['Classical Athens','Acropolis of Athens','Acropolis Museum','Choose an early entry slot at the @.','Explore the sculptures at the @.'],
      ['Agora and market','Ancient Agora of Athens','Monastiraki Square','Walk the ruins of the @.','Browse the streets off @ and stop for souvlaki.'],
      ['The city gardens','Syntagma Square','National Garden, Athens','Begin by the parliament building on @.','Follow the shady paths of the @.'],
      ['The coast','Stavros Niarchos Foundation Cultural Center','Flisvos Marina','Explore the grounds of the @.','Walk by @ at dusk.'],
      ['A hilltop view','Benaki Museum of Greek Culture','Mount Lycabettus','Start with the collection at the @.','Go up @ before sunset for the city views.'],
      ['A day at the cape','Lake Vouliagmeni','Temple of Poseidon, Sounion','Check access and fees at @.','Arrange a ride to the @ and back.'],
    ]),
  place('PEN','George Town','Malaysia',5.415,100.335,
    ['Culture','Food','Nature'],[12,1,2,3],[3600,1050,700,1.03],
    'Street art and hawker stalls line a compact heritage quarter.',
    'The beaches and hill walks sit outside the historic centre.',
    'George Town','Armenian Street, Penang',[
      ['The waterfront','Clan Jetties of Penang','Khoo Kongsi','Explore the boardwalks of @ and respect residents’ privacy.','Look for carved detail at @.'],
      ['Penang from above','Penang Hill','Kek Lok Si Temple','Check the funicular schedule for @.','Visit @ on the way back to town.'],
      ['Peranakan history','Pinang Peranakan Mansion','Little India, George Town','See the period rooms at @.','Try a banana leaf lunch in @.'],
      ['A day by the sea','Tropical Spice Garden','Batu Ferringhi Beach','Walk the hillside trails of the @.','Finish the day by the sea at @.'],
      ['Old mansions','Cheong Fatt Tze Mansion','Fort Cornwallis','Check tour times at @.','Continue on foot towards @.'],
      ['An evening out','Penang Botanic Gardens','Gurney Drive','Walk the paths at @.','Check the evening food options near @.'],
    ]),
  place('CNX','Chiang Mai','Thailand',18.788,98.985,
    ['Culture','Nature','Food'],[11,12,1],[3200,1050,650,1.08],
    'Northern Thai food and forest temples sit close to the old city.',
    'Seasonal smoke can spoil mountain views. Check air quality before travel.',
    'Old City','Tha Phae Gate',[
      ['Old city temples','Wat Phra Singh','Wat Chedi Luang','Visit the temple halls at @.','Walk through the old city to @.'],
      ['The mountain road','Wat Pha Lat','Wat Phra That Doi Suthep','Pause in the forest at @.','Continue up the mountain to @ for views.'],
      ['The riverside','Warorot Market','Ping River, Chiang Mai','Browse the produce and snacks at @.','Find a riverside café by the @.'],
      ['Arts and crafts','Baan Kang Wat','Wat Umong','Look for small workshops at @.','Explore the temple tunnels at @.'],
      ['Northern gardens','Queen Sirikit Botanic Garden','Mae Sa Waterfall','Check garden and trail access at the @.','Continue to @ if conditions allow.'],
      ['Cafés and shops','Nimmanhaemin Road','Chiang Mai Night Bazaar','Choose a coffee stop near @.','Browse the stalls of the @.'],
    ]),
  place('HAN','Hanoi','Vietnam',21.028,105.854,
    ['Culture','City life','Food'],[3,4,10,11],[3400,1150,650,0.97],
    'The Old Quarter puts coffee, street food and lakeside walks close together.',
    'Noise and narrow pavements can make the old town exhausting.',
    'Old Quarter','Hoàn Kiếm Lake',[
      ['Old Quarter on foot','Ngọc Sơn Temple','Đồng Xuân Market','Start with a circuit of the lake and @.','Follow the Old Quarter streets to @.'],
      ['Art and scholarship','Temple of Literature, Hanoi','Vietnam National Fine Arts Museum','Explore the courtyards of the @.','Take time over the collections at the @.'],
      ['The French Quarter','Vietnamese Women’s Museum','Hanoi Opera House','Begin at the @.','Walk the French Quarter to the @.'],
      ['West Lake','Trấn Quốc Pagoda','West Lake, Hanoi','Take in the lakeside setting of @.','Follow a stretch of @ and pause for coffee.'],
      ['A day in Ninh Bình','Tràng An','Hoa Lư Ancient Capital','Allow an early departure for a boat tour at @.','Explore @ before heading back to Hanoi.'],
      ['Historic Hanoi','Imperial Citadel of Thăng Long','Hanoi Train Station','Learn about the old capital at the @.','End the walk near @ and choose a local dinner spot.'],
    ]),
  place('KTM','Kathmandu','Nepal',27.717,85.324,
    ['Nature','Culture','Food'],[3,4,10,11],[3500,1100,700,1.15],
    'Explore valley temples and hill towns on short excursions.',
    'Winter haze can obscure mountain views and evenings get cold.',
    'Thamel','Garden of Dreams',[
      ['Historic courtyards','Kathmandu Durbar Square','Asan Bazaar','Follow the courtyards around @.','Wander the trading streets of @.'],
      ['Sacred sites','Boudhanath Stupa','Pashupatinath Temple','Walk the stupa circuit at @.','Check visitor areas and local customs at @.'],
      ['Woodwork in Bhaktapur','Bhaktapur Durbar Square','Pottery Square, Bhaktapur','Start among the temples of @.','Look for craftspeople at @.'],
      ['Patan on foot','Patan Museum','Golden Temple, Patan','Visit the bronze collections at @.','Explore the courtyards of the @.'],
      ['A day above the valley','Nagarkot View Tower','Changu Narayan Temple','Check visibility before leaving for @.','Stop at @ on the return trip.'],
      ['Looking over the city','Swayambhunath','National Museum of Nepal','Allow time for the steps up to @.','Check exhibition hours at the @.'],
    ]),
  place('MCT','Muscat','Oman',23.588,58.383,
    ['Beaches','Nature','Culture'],[11,12,1,2,3],[6000,1700,1550,1.01],
    'Combine sea views, mountain drives and an evening in the souq.',
    'Long distances between districts make a car or driver useful.',
    'Mutrah','Mutrah Corniche',[
      ['The old port','Mutrah Fort','Mutrah Souq','Climb up to @ for views over the port.','Head into the lanes of @ for spices and souvenirs.'],
      ['Mosque and opera','Sultan Qaboos Grand Mosque','Royal Opera House Muscat','Confirm visitor hours and dress rules at the @.','Look up tours or performances at the @.'],
      ['Old Muscat','National Museum of Oman','Al Alam Palace','Explore maritime history at the @.','Walk to the gates of @.'],
      ['On the coast','Qurum Natural Park','Qurum Beach','Stroll through @ before the day heats up.','Head to @ for a late afternoon walk.'],
      ['A day in Nizwa','Nizwa Fort','Nizwa Souq','Leave early for the ramparts of @.','Try local dates in @ before returning to Muscat.'],
      ['East of Muscat','Qantab Beach','Marina Bandar Al Rowdha','Explore the cove at @.','Check boat tours from @ if the sea is calm.'],
    ]),
  place('SAI','Siem Reap','Cambodia',13.363,103.86,
    ['Culture','Nature','Food'],[11,12,1,2],[3200,1000,950,1.27],
    'Several days let you explore Angkor beyond its best-known temples.',
    'Temple passes and a driver cost extra. Book time to rest in the heat.',
    'Old Market','Siem Reap River',[
      ['The classic temples','Angkor Wat','Bayon Temple','Plan an early start for @.','Look for the carved faces at @.'],
      ['Trees and stone','Ta Prohm','Banteay Kdei','See the roots wrapped around @.','Continue to the quieter courtyards of @.'],
      ['A day in town','Angkor National Museum','Old Market, Siem Reap','Explore the galleries of the @.','Browse food stalls near the @.'],
      ['Beyond the main loop','Banteay Srei','Pre Rup','Arrange a driver to see the sandstone carvings at @.','Visit @ on the way back to town.'],
      ['Water and stone','Preah Khan','Neak Pean','Walk through the vaulted passages at @.','Follow the boardwalk towards @.'],
      ['The quieter temples','Bakong Temple','Preah Ko','Visit the temple mountain at @.','Explore the brick towers of @.'],
    ]),
  place('HKG','Hong Kong','Hong Kong SAR',22.32,114.17,
    ['City life','Food','Nature','Nightlife'],[10,11,12,1,2],[9500,1900,850,1.03],
    'Take the ferry from the skyline to dim sum, then head for the hills.',
    'Central rooms are often compact and harbour views command a premium.',
    'Tsim Sha Tsui','Avenue of Stars, Hong Kong',[
      ['The harbour','Star Ferry Pier, Tsim Sha Tsui','Victoria Peak','Board a harbour crossing at @.','Go up to @ while visibility is good.'],
      ['Kowloon markets','Mong Kok Flower Market','Temple Street Night Market','Browse the stalls of @.','Choose a street dinner near @.'],
      ['A day on Lantau','Tian Tan Buddha','Tai O','Allow time for the journey to the @.','Check the last return bus before visiting @.'],
      ['Historic Central','Man Mo Temple','Tai Kwun','Explore the incense-filled halls of @.','Find a gallery in the restored buildings of @.'],
      ['The south shore','Repulse Bay','Stanley Market','Start by the water at @.','Head to @ for shops and lunch.'],
      ['West Kowloon art','M+ Museum','West Kowloon Art Park','Explore contemporary design at @.','Stay for the harbour views in @.'],
    ]),
  place('ICN','Seoul','South Korea',37.566,126.978,
    ['City life','Food','Culture','Nightlife'],[4,5,6,9,10],[7300,1900,750,1.03],
    'Royal palaces, market lunches and music venues make varied days.',
    'The airport transfer is long and January can be bitterly cold.',
    'Myeongdong','Cheonggyecheon',[
      ['Royal Seoul','Gyeongbokgung Palace','Bukchon Hanok Village','Start with the palace courtyards at @.','Check residential visiting hours for @.'],
      ['Markets and design','Gwangjang Market','Dongdaemun Design Plaza','Try a market lunch at @.','Walk around the curves of @ at dusk.'],
      ['Han River views','Yeouido Hangang Park','Hongdae','Pack a riverside picnic for @.','Head to @ for cafés and music.'],
      ['An urban forest','Seoul Forest','Seongsu-dong','Follow the park paths at @.','Look for cafés in the converted warehouses of @.'],
      ['Tea houses','Changdeokgung Palace','Insadong','Reserve ahead if visiting the gardens at @.','Stop for a tea break in @.'],
      ['Art and skyline','National Museum of Korea','N Seoul Tower','Choose a gallery at the @.','Head up to @ before sunset.'],
    ]),
  place('TBS','Tbilisi','Georgia',41.715,44.827,
    ['Culture','Food','Nature'],[4,5,6,9,10],[4700,1400,700,1.13],
    'Old-town balconies, sulphur baths and Georgian bakeries reward slow walks.',
    'Steep streets and winter weather can limit excursions.',
    'Old Tbilisi','Abanotubani',[
      ['Across the river','Bridge of Peace, Tbilisi','Rike Park','Take a riverside walk to the @.','Pause across the water in @.'],
      ['Old streets','Sioni Cathedral','Meidan Bazaar','Visit the old quarter around @.','Explore local crafts at @.'],
      ['Galleries and façades','Georgian National Museum','Rustaveli Avenue','Start with a collection at the @.','Follow @ to a café.'],
      ['A day in Mtskheta','Jvari Monastery','Svetitskhoveli Cathedral','Book a return ride to @.','Allow a town walk around @ before returning.'],
      ['Hilltop views','Mtatsminda Park','Freedom Square, Tbilisi','Check funicular access to @.','Return to the centre for a walk near @.'],
      ['Markets and art','Dry Bridge Market','Fabrika Tbilisi','Browse the stalls of @.','Cross the river to the courtyard at @.'],
    ]),
  place('CDG','Paris','France',48.857,2.352,
    ['City life','Culture','Food'],[4,5,6,9,10],[13900,3000,1200,1.03],
    'Walk along the Seine between museums, bookshops and bakeries.',
    'Popular museums often require timed entries and central stays cost more.',
    'Latin Quarter','Luxembourg Gardens',[
      ['Along the Seine','Louvre Museum','Tuileries Garden','Pick a wing and reserve a slot at the @.','Walk through the @ after lunch.'],
      ['Paris from above','Trocadéro Gardens','Eiffel Tower','Start with tower views from @.','Reserve ahead if you want to go up the @.'],
      ['The islands','Sainte-Chapelle','Île Saint-Louis','Check ticket times to see the stained glass at @.','Take a slow walk across @.'],
      ['The Left Bank','Musée d’Orsay','Saint-Germain-des-Prés','Choose an Impressionist gallery at the @.','Set aside café time in @.'],
      ['Montmartre','Sacré-Cœur, Paris','Place du Tertre','Visit @ and enjoy the view over the city.','Look for artists around @.'],
      ['A day at Versailles','Palace of Versailles','Gardens of Versailles','Take an early train to visit the @.','Leave the afternoon for the @.'],
    ]),
  place('FCO','Rome','Italy',41.903,12.496,
    ['Culture','Food','City life'],[4,5,6,9,10],[10800,2600,1000,1.04],
    'Explore Roman ruins on foot and save the evenings for trattorias.',
    'Timed tickets and summer heat require planning ahead.',
    'Monti','Piazza della Madonna dei Monti',[
      ['Ancient Rome','Colosseum','Roman Forum','Book a timed visit to the @.','Allow a second block of time for the @.'],
      ['Fountains and squares','Trevi Fountain','Piazza Navona','Go early to the @.','Wind through the lanes to @.'],
      ['A day at the Vatican','Vatican Museums','St Peter’s Square','Reserve ahead for the @.','Finish with a walk to @.'],
      ['Across the Tiber','Campo de’ Fiori','Trastevere','Look for market stalls in @.','Cross the river for an evening in @.'],
      ['Gardens and sculpture','Galleria Borghese','Pincian Hill','Reserve a gallery slot at the @.','Walk across the park towards @.'],
      ['The centre on foot','Pantheon, Rome','Spanish Steps','Check visitor tickets for the @.','Finish the walk near the @.'],
    ]),
  place('LHR','London','United Kingdom',51.507,-0.128,
    ['Culture','City life','Nightlife','Food'],[5,6,7,9],[15300,3200,1600,1.02],
    'Many major museums have free galleries, with theatre nearby at night.',
    'Rooms and transport cost more than in many other European cities.',
    'South Bank','Southbank Centre',[
      ['Westminster','Westminster Abbey','St James’s Park','Check visiting times for @.','Walk through @ on the way to Buckingham Palace.'],
      ['By the Thames','Tate Modern','Borough Market','Explore a floor of @.','Look for a market lunch at @.'],
      ['A West End evening','British Museum','Covent Garden','Pick a collection at the @.','Have dinner in @ before a show.'],
      ['The old city','Tower of London','Tower Bridge','Reserve the morning for the @.','Cross the Thames on @.'],
      ['South Kensington','Victoria and Albert Museum','Hyde Park','Explore design collections at the @.','Take a break by the water in @.'],
      ['The river east','Cutty Sark','Greenwich Park','Start by the river at the @.','Follow the paths up @ for views.'],
    ]),
  place('SYD','Sydney','Australia',-33.869,151.209,
    ['Beaches','Nature','City life','Food'],[10,11,12,1,2,3],[12000,2800,1350,1.08],
    'Ferries and coastal paths link a harbour city with surf beaches.',
    'Long flights and jet lag make short trips hard to justify.',
    'Circular Quay','The Rocks, Sydney',[
      ['Harbour icons','Sydney Opera House','Royal Botanic Garden Sydney','Explore the forecourt at the @.','Follow the waterfront into the @.'],
      ['The coast on foot','Bondi Beach','Coogee Beach','Check coastal path conditions at @.','Walk towards @ with breaks along the way.'],
      ['Across the harbour','Manly Wharf','Shelly Beach, Manly','Ride the ferry to @.','Follow the coastal path towards @.'],
      ['Art in the city','Art Gallery of New South Wales','Hyde Park, Sydney','Visit a gallery at the @.','Head towards the city centre through @.'],
      ['A day in the Blue Mountains','Echo Point, Katoomba','Leura Village','Check visibility and transport before leaving for @.','Stop in @ before returning to Sydney.'],
      ['An inner-city lunch','Darling Harbour','Chinatown, Sydney','Walk around @.','Choose a final dinner in @.'],
    ]),
]

// Keep origins small enough to ship with a browser-only preview.
const hubs = [
  ['CCU','Kolkata','India',22.573,88.364],
  ['BOM','Mumbai','India',19.076,72.878],
  ['DEL','Delhi','India',28.614,77.209],
  ['BLR','Bengaluru','India',12.972,77.595],
  ['MAA','Chennai','India',13.083,80.271],
  ['HYD','Hyderabad','India',17.385,78.487],
  ['AMD','Ahmedabad','India',23.023,72.572],
  ['COK','Kochi','India',9.932,76.267],
  ['PNQ','Pune','India',18.52,73.857],
  ['BBI','Bhubaneswar','India',20.297,85.825],
  ['IXB','Siliguri','India',26.727,88.428],
  ['GAU','Guwahati','India',26.145,91.736],
  ['JAI','Jaipur','India',26.912,75.787],
  ['GOI','Goa','India',15.49,73.828],
  ['TRV','Thiruvananthapuram','India',8.525,76.937],
  ['LKO','Lucknow','India',26.847,80.946],
  ['ATQ','Amritsar','India',31.634,74.872],
  ['AUH','Abu Dhabi','UAE',24.454,54.377],
  ['SHJ','Sharjah','UAE',25.347,55.421],
  ['DOH','Doha','Qatar',25.286,51.534],
  ['RUH','Riyadh','Saudi Arabia',24.714,46.675],
  ['JED','Jeddah','Saudi Arabia',21.544,39.173],
  ['KWI','Kuwait City','Kuwait',29.375,47.977],
  ['BAH','Manama','Bahrain',26.223,50.587],
  ['AMM','Amman','Jordan',31.953,35.911],
  ['GYD','Baku','Azerbaijan',40.41,49.867],
  ['DAC','Dhaka','Bangladesh',23.81,90.413],
  ['ISB','Islamabad','Pakistan',33.684,73.048],
  ['KHI','Karachi','Pakistan',24.861,67.01],
  ['ALA','Almaty','Kazakhstan',43.238,76.945],
  ['TAS','Tashkent','Uzbekistan',41.299,69.24],
  ['PEK','Beijing','China',39.904,116.407],
  ['PVG','Shanghai','China',31.23,121.474],
  ['CAN','Guangzhou','China',23.129,113.264],
  ['TPE','Taipei','Taiwan',25.034,121.565],
  ['KIX','Osaka','Japan',34.694,135.502],
  ['MNL','Manila','Philippines',14.6,120.984],
  ['CEB','Cebu City','Philippines',10.315,123.885],
  ['CGK','Jakarta','Indonesia',-6.209,106.846],
  ['LGK','Langkawi','Malaysia',6.35,99.8],
  ['MEL','Melbourne','Australia',-37.814,144.963],
  ['BNE','Brisbane','Australia',-27.469,153.025],
  ['PER','Perth','Australia',-31.95,115.86],
  ['AKL','Auckland','New Zealand',-36.849,174.763],
  ['DUB','Dublin','Ireland',53.35,-6.26],
  ['MAN','Manchester','United Kingdom',53.48,-2.243],
  ['AMS','Amsterdam','Netherlands',52.368,4.904],
  ['FRA','Frankfurt','Germany',50.111,8.682],
  ['MUC','Munich','Germany',48.135,11.582],
  ['BER','Berlin','Germany',52.52,13.405],
  ['ZRH','Zürich','Switzerland',47.377,8.542],
  ['VIE','Vienna','Austria',48.208,16.374],
  ['BRU','Brussels','Belgium',50.85,4.352],
  ['BCN','Barcelona','Spain',41.385,2.173],
  ['MAD','Madrid','Spain',40.417,-3.704],
  ['LIS','Lisbon','Portugal',38.722,-9.139],
  ['MXP','Milan','Italy',45.464,9.19],
  ['CPH','Copenhagen','Denmark',55.676,12.568],
  ['ARN','Stockholm','Sweden',59.33,18.069],
  ['HEL','Helsinki','Finland',60.17,24.938],
  ['PRG','Prague','Czechia',50.076,14.438],
  ['WAW','Warsaw','Poland',52.23,21.012],
  ['BUD','Budapest','Hungary',47.498,19.04],
  ['YYZ','Toronto','Canada',43.653,-79.383],
  ['YVR','Vancouver','Canada',49.283,-123.121],
  ['YUL','Montreal','Canada',45.502,-73.567],
  ['JFK','New York','United States',40.713,-74.006],
  ['LAX','Los Angeles','United States',34.052,-118.244],
  ['SFO','San Francisco','United States',37.775,-122.419],
  ['SEA','Seattle','United States',47.606,-122.332],
  ['ORD','Chicago','United States',41.878,-87.63],
  ['DFW','Dallas','United States',32.777,-96.797],
  ['BOS','Boston','United States',42.36,-71.059],
  ['IAD','Washington DC','United States',38.907,-77.037],
  ['MIA','Miami','United States',25.762,-80.192],
  ['ATL','Atlanta','United States',33.749,-84.388],
  ['MEX','Mexico City','Mexico',19.433,-99.133],
  ['GRU','São Paulo','Brazil',-23.55,-46.633],
  ['EZE','Buenos Aires','Argentina',-34.604,-58.382],
  ['LIM','Lima','Peru',-12.046,-77.043],
  ['CAI','Cairo','Egypt',30.044,31.236],
  ['NBO','Nairobi','Kenya',-1.292,36.822],
  ['ADD','Addis Ababa','Ethiopia',8.981,38.76],
  ['CPT','Cape Town','South Africa',-33.925,18.424],
  ['JNB','Johannesburg','South Africa',-26.204,28.047],
  ['LOS','Lagos','Nigeria',6.524,3.379],
  ['CMN','Casablanca','Morocco',33.574,-7.59],
  ['MRU','Mauritius','Mauritius',-20.349,57.552],
]

export const origins = [
  ...hubs.map(([id,name,country,lat,lng]) => ({id,name,country,lat,lng})),
  ...cities.map(({id,name,country,lat,lng}) => ({id,name,country,lat,lng})),
]

const DAY = 86400000
const iso = ms => new Date(ms).toISOString().slice(0, 10)
function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return NaN
  const ms = Date.parse(value + 'T00:00:00Z')
  return Number.isFinite(ms) && iso(ms) === value ? ms : NaN
}
function localToday() {
  const date = new Date()
  return iso(date.getTime() - date.getTimezoneOffset() * 60000)
}

function distance(a,b) {
  const rad = Math.PI / 180
  const h = Math.sin((a.lat-b.lat)*rad/2)**2 +
    Math.cos(a.lat*rad) * Math.cos(b.lat*rad) * Math.sin((a.lng-b.lng)*rad/2)**2
  return Math.round(12742 * Math.asin(Math.sqrt(Math.min(1,h))))
}

// All multipliers are illustrative assumptions. Vary weekly demand, seasonal
// peaks and the year-end holiday period without inventing available fares.
function dayFactors(city, ms) {
  const d = new Date(ms)
  const month = d.getUTCMonth() + 1
  const date = d.getUTCDate()
  const day = d.getUTCDay()
  const holiday = (month === 12 && date >= 20) || (month === 1 && date <= 3)
  const inSeason = city.months.includes(month)
  const demand = holiday ? 1.3 : inSeason ? 1.07 : 0.97
  // Weekends drive the leisure model. For large cities, model the start
  // and end of the business week as higher-demand periods as well.
  const flight = city.tags.includes('City life') ? [1.06,1.08,0.97,0.94,1,1.11,1.02]
    : city.tags.includes('Beaches') ? [1.12,0.99,0.94,0.94,1,1.12,1.08]
    : [1.09,1.02,0.94,0.95,1,1.1,1.06]
  return {
    flight: demand * flight[day],
    stay: demand * (day === 5 || day === 6 ? 1.1 : 1),
    inSeason,
  }
}

const round = n => 50 * Math.round(n / 50)
function estimate(city, origin, start, nights, beginShift, flex, adults, visaReserve) {
  const km = distance(origin,city)
  // A one-way, direct-equivalent duration for comparison. Excludes layovers.
  const hours = Math.round((0.65 + km/800) * 10) / 10
  const [room, food, local, air] = city.rates
  const returnFare = (7800 + 5.8 * Math.min(3000,km) + 4.5 * Math.max(0,km-3000)) * air
  const fixed = {
    food: round(food * adults * (nights + 1)),
    local: round(local * adults * (nights + 1)),
    visa: origin.country === city.country ? 0 : Math.round(visaReserve * adults),
  }
  const candidates = []
  // Prefix sums let the entire date window share the same nightly estimates.
  const values = [], stays = [0], seasons = [0]
  for (let i = beginShift; i <= flex + nights; i++) {
    const factors = dayFactors(city, start + i * DAY)
    values.push(factors.flight)
    stays.push(stays[stays.length-1] + factors.stay)
    seasons.push(seasons[seasons.length-1] + Number(factors.inSeason))
  }
  for (let shift = beginShift; shift <= flex; shift++) {
    const i = shift - beginShift
    const costs = {
      flights: round(adults * returnFare * (values[i] + values[i+nights]) / 2),
      hotel: round(Math.ceil(adults/2) * room * (stays[i+nights]-stays[i])),
      ...fixed,
    }
    const total = Object.values(costs).reduce((sum,n) => sum + n,0)
    candidates.push({
      start: iso(start + DAY * shift), end: iso(start + DAY * (shift + nights)),
      shift, costs, total, seasonFit: (seasons[i+nights] - seasons[i]) / nights,
    })
  }
  const best = candidates.reduce((a,b) => b.total < a.total ||
    (b.total === a.total && Math.abs(b.shift) < Math.abs(a.shift)) ? b : a)
  const baseTotal = candidates.find(c => c.shift === 0)?.total ?? null
  return {
    ...city, ...best, origin:origin.id, km, hours, nights, adults, baseTotal,
    savings: baseTotal == null ? 0 : baseTotal - best.total,
    alternatives: candidates.map(({start,end,total,shift}) => ({start,end,total,shift})),
    estimated: true, rooms: Math.ceil(adults/2),
  }
}

/**
 * Return a ranked shortlist from the local catalog. All amounts are whole-party
 * INR. Preserve trip length while shifting both dates by up to flex days.
 * Over-budget places remain visible for comparisons. Invalid or past-only
 * searches return an empty list instead of silently changing the trip.
 */
export function search(options = {}) {
  const {origin, start, end, flex=0, adults=1, budget=0, interests=[], visaReserve=4000, today=localToday()} = options
  const from = origins.find(o => o.id === String(origin).toUpperCase())
  const first = dateValue(start)
  const nights = (dateValue(end) - first) / DAY
  const beginShift = Math.max((dateValue(today) - first) / DAY, -flex)
  if (!from || !Number.isInteger(nights) || nights < 1 || nights > 366 ||
      !Number.isInteger(flex) || flex < 0 || flex > 365 || !Number.isFinite(beginShift) || beginShift > flex ||
      !Number.isInteger(adults) || adults < 1 || adults > 100 || !Number.isFinite(visaReserve) || visaReserve < 0 ||
      !Number.isFinite(budget) || budget < 0 || !Array.isArray(interests)) return []

  const chosen = [...new Set(interests.map(s => String(s).toLowerCase()))]
  const list = cities.filter(city => city.id !== from.id).map(city => {
    const result = estimate(city, from, first, nights, beginShift, flex, adults, visaReserve)
    const match = chosen.filter(tag => city.tags.some(t => t.toLowerCase() === tag))
    const relative = result.total / (budget || (20000 + nights*8000)*adults)
    const overBudget = budget > 0 && result.total > budget
    // Without a preference, reward a wider choice of activities. Explicit
    // interests replace that rule. This score is a sorting aid, not a probability.
    const fitPenalty = chosen.length ? 30*(1-match.length/chosen.length) : 2*(4-city.tags.length)
    const score = 100 - Math.min(27,relative * 13) -
      (overBudget ? 12 + Math.min(20, (relative-1)*18) : 0) -
      (1-result.seasonFit)*13 - Math.min(20, result.hours * (nights < 4 ? 2.1 : 0.85)) -
      fitPenalty
    return {...result, overBudget, score: Math.max(1, Math.round(score*10)/10)}
  })
  return list.sort((a,b) => b.score - a.score || a.total - b.total || a.id.localeCompare(b.id))
}

/** Draft only. Verify opening days and times and price day trips separately. */
export function itinerary(result) {
  const plan = destinations.get(result?.id)
  const first = dateValue(result?.start)
  const nights = (dateValue(result?.end) - first) / DAY
  if (!plan || !Number.isInteger(nights) || nights < 1 || nights > 366) return []
  const {name,base} = cities.find(c => c.id === result.id)
  return Array.from({length:nights + 1}, (_,i) => {
    const date = iso(first + i * DAY)
    if (i === 0) return {
      date, title:'Arrive in ' + name, places:[plan.welcome],
      activities:['Check in near ' + base + '.', 'If time allows, explore ' + plan.welcome + ' before dinner.'],
    }
    if (i === nights) return {
      date, title:'Journey home', places:[],
      activities:['Check out and leave time for the airport transfer.', 'Confirm the terminal and check-in deadline with your airline.'],
    }
    if (i <= plan.days.length) {
      const [title, a, b, morning, afternoon] = plan.days[i-1]
      return { date, title, places:[a,b], activities:[morning.replace('@',a), afternoon.replace('@',b)] }
    }
    const extra = [
      ['Local flavours','Look for a cooking class near your hotel.', 'Try a regional dish at a neighbourhood restaurant.'],
      ['A quiet day','Sleep in and take a short walk nearby.', 'Leave the afternoon free for rest or laundry.'],
      ['Follow a local guide','Find a walking tour that fits your interests.', 'Return independently to a stop you liked.'],
      ['A free day','Catch up on a missed stop or try a new café.', 'Keep the evening open for local events.'],
    ][(i - plan.days.length - 1) % 4]
    return {date, title:extra[0], places:[], activities:extra.slice(1)}
  })
}
