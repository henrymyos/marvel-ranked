// IMDb ratings from the official datasets (datasets.imdbws.com).
// Regenerate with scripts/fetch-imdb.mjs.
const IMDB_SNAPSHOT = "2026-12-19";
const IMDB = {
  "Iron Man": {
    "rating": 7.9,
    "votes": 1264127,
    "id": "tt0371746"
  },
  "The Incredible Hulk": {
    "rating": 6.6,
    "votes": 584456,
    "id": "tt0800080"
  },
  "Iron Man 2": {
    "rating": 6.9,
    "votes": 968519,
    "id": "tt1228705"
  },
  "Thor": {
    "rating": 7,
    "votes": 994599,
    "id": "tt0800369"
  },
  "Captain America: The First Avenger": {
    "rating": 6.9,
    "votes": 999601,
    "id": "tt0458339"
  },
  "The Avengers": {
    "rating": 8,
    "votes": 1599251,
    "id": "tt0848228"
  },
  "Iron Man 3": {
    "rating": 7.1,
    "votes": 994464,
    "id": "tt1300854"
  },
  "Thor: The Dark World": {
    "rating": 6.7,
    "votes": 801275,
    "id": "tt1981115"
  },
  "Captain America: The Winter Soldier": {
    "rating": 7.7,
    "votes": 1001170,
    "id": "tt1843866"
  },
  "Guardians of the Galaxy": {
    "rating": 8,
    "votes": 1397343,
    "id": "tt2015381"
  },
  "Avengers: Age of Ultron": {
    "rating": 7.3,
    "votes": 1036917,
    "id": "tt2395427"
  },
  "Ant-Man": {
    "rating": 7.2,
    "votes": 804082,
    "id": "tt0478970"
  },
  "Captain America: Civil War": {
    "rating": 7.8,
    "votes": 962470,
    "id": "tt3498820"
  },
  "Doctor Strange": {
    "rating": 7.5,
    "votes": 908744,
    "id": "tt1211837"
  },
  "Guardians of the Galaxy Vol. 2": {
    "rating": 7.6,
    "votes": 857299,
    "id": "tt3896198"
  },
  "Spider-Man: Homecoming": {
    "rating": 7.4,
    "votes": 852185,
    "id": "tt2250912"
  },
  "Thor: Ragnarok": {
    "rating": 7.9,
    "votes": 925414,
    "id": "tt3501632"
  },
  "Black Panther": {
    "rating": 7.3,
    "votes": 936875,
    "id": "tt1825683"
  },
  "Avengers: Infinity War": {
    "rating": 8.4,
    "votes": 1434166,
    "id": "tt4154756"
  },
  "Ant-Man and the Wasp": {
    "rating": 7,
    "votes": 514498,
    "id": "tt5095030"
  },
  "Captain Marvel": {
    "rating": 6.7,
    "votes": 681452,
    "id": "tt4154664"
  },
  "Avengers: Endgame": {
    "rating": 8.4,
    "votes": 1520366,
    "id": "tt4154796"
  },
  "Spider-Man: Far From Home": {
    "rating": 7.3,
    "votes": 689904,
    "id": "tt6320628"
  },
  "Black Widow": {
    "rating": 6.6,
    "votes": 497988,
    "id": "tt3480822"
  },
  "Shang-Chi and The Legend of the Ten Rings": {
    "rating": 7.3,
    "votes": 514503,
    "id": "tt9376612"
  },
  "Eternals": {
    "rating": 6.2,
    "votes": 443696,
    "id": "tt9032400"
  },
  "Spider-Man: No Way Home": {
    "rating": 8.1,
    "votes": 1096853,
    "id": "tt10872600"
  },
  "Doctor Strange in the Multiverse of Madness": {
    "rating": 6.8,
    "votes": 572668,
    "id": "tt9419884"
  },
  "Thor: Love and Thunder": {
    "rating": 6.1,
    "votes": 483972,
    "id": "tt10648342"
  },
  "Black Panther: Wakanda Forever": {
    "rating": 6.6,
    "votes": 411234,
    "id": "tt9114286"
  },
  "Ant-Man and the Wasp: Quantumania": {
    "rating": 6,
    "votes": 286385,
    "id": "tt10954600"
  },
  "Guardians of the Galaxy Vol. 3": {
    "rating": 7.9,
    "votes": 498257,
    "id": "tt6791350"
  },
  "The Marvels": {
    "rating": 5.4,
    "votes": 176991,
    "id": "tt10676048"
  },
  "Deadpool and Wolverine": {
    "rating": 7.5,
    "votes": 609502,
    "id": "tt6263850"
  },
  "Captain America: Brave New World": {
    "rating": 5.6,
    "votes": 203525,
    "id": "tt14513804"
  },
  "Thunderbolts*": {
    "rating": 7.1,
    "votes": 323178,
    "id": "tt20969586"
  },
  "The Fantastic Four: First Steps": {
    "rating": 6.8,
    "votes": 309698,
    "id": "tt10676052"
  },
  "Spider-Man: Brand New Day": {
    "rating": 7.8,
    "votes": 426869,
    "id": "tt22084616"
  },
  "Avengers: Doomsday": {
    "rating": 6.9,
    "votes": 93871,
    "id": "tt21357150"
  }
};
