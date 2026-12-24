// IMDb ratings from the official datasets (datasets.imdbws.com).
// Regenerate with scripts/fetch-imdb.mjs.
const IMDB_SNAPSHOT = "2026-12-23";
const IMDB = {
  "Iron Man": {
    "rating": 7.9,
    "votes": 1266001,
    "id": "tt0371746"
  },
  "The Incredible Hulk": {
    "rating": 6.6,
    "votes": 585472,
    "id": "tt0800080"
  },
  "Iron Man 2": {
    "rating": 6.9,
    "votes": 969972,
    "id": "tt1228705"
  },
  "Thor": {
    "rating": 7,
    "votes": 996043,
    "id": "tt0800369"
  },
  "Captain America: The First Avenger": {
    "rating": 6.9,
    "votes": 1001256,
    "id": "tt0458339"
  },
  "The Avengers": {
    "rating": 8,
    "votes": 1602296,
    "id": "tt0848228"
  },
  "Iron Man 3": {
    "rating": 7.1,
    "votes": 995879,
    "id": "tt1300854"
  },
  "Thor: The Dark World": {
    "rating": 6.7,
    "votes": 802475,
    "id": "tt1981115"
  },
  "Captain America: The Winter Soldier": {
    "rating": 7.7,
    "votes": 1002795,
    "id": "tt1843866"
  },
  "Guardians of the Galaxy": {
    "rating": 8,
    "votes": 1398720,
    "id": "tt2015381"
  },
  "Avengers: Age of Ultron": {
    "rating": 7.3,
    "votes": 1039704,
    "id": "tt2395427"
  },
  "Ant-Man": {
    "rating": 7.2,
    "votes": 805278,
    "id": "tt0478970"
  },
  "Captain America: Civil War": {
    "rating": 7.8,
    "votes": 964342,
    "id": "tt3498820"
  },
  "Doctor Strange": {
    "rating": 7.5,
    "votes": 910088,
    "id": "tt1211837"
  },
  "Guardians of the Galaxy Vol. 2": {
    "rating": 7.6,
    "votes": 858522,
    "id": "tt3896198"
  },
  "Spider-Man: Homecoming": {
    "rating": 7.4,
    "votes": 853674,
    "id": "tt2250912"
  },
  "Thor: Ragnarok": {
    "rating": 7.9,
    "votes": 927081,
    "id": "tt3501632"
  },
  "Black Panther": {
    "rating": 7.3,
    "votes": 938143,
    "id": "tt1825683"
  },
  "Avengers: Infinity War": {
    "rating": 8.4,
    "votes": 1438547,
    "id": "tt4154756"
  },
  "Ant-Man and the Wasp": {
    "rating": 7,
    "votes": 515550,
    "id": "tt5095030"
  },
  "Captain Marvel": {
    "rating": 6.7,
    "votes": 682490,
    "id": "tt4154664"
  },
  "Avengers: Endgame": {
    "rating": 8.4,
    "votes": 1525171,
    "id": "tt4154796"
  },
  "Spider-Man: Far From Home": {
    "rating": 7.3,
    "votes": 691456,
    "id": "tt6320628"
  },
  "Black Widow": {
    "rating": 6.6,
    "votes": 499032,
    "id": "tt3480822"
  },
  "Shang-Chi and The Legend of the Ten Rings": {
    "rating": 7.3,
    "votes": 516270,
    "id": "tt9376612"
  },
  "Eternals": {
    "rating": 6.2,
    "votes": 444572,
    "id": "tt9032400"
  },
  "Spider-Man: No Way Home": {
    "rating": 8.1,
    "votes": 1099194,
    "id": "tt10872600"
  },
  "Doctor Strange in the Multiverse of Madness": {
    "rating": 6.8,
    "votes": 574245,
    "id": "tt9419884"
  },
  "Thor: Love and Thunder": {
    "rating": 6.1,
    "votes": 485245,
    "id": "tt10648342"
  },
  "Black Panther: Wakanda Forever": {
    "rating": 6.6,
    "votes": 412447,
    "id": "tt9114286"
  },
  "Ant-Man and the Wasp: Quantumania": {
    "rating": 6,
    "votes": 287486,
    "id": "tt10954600"
  },
  "Guardians of the Galaxy Vol. 3": {
    "rating": 7.9,
    "votes": 499551,
    "id": "tt6791350"
  },
  "The Marvels": {
    "rating": 5.4,
    "votes": 177930,
    "id": "tt10676048"
  },
  "Deadpool and Wolverine": {
    "rating": 7.5,
    "votes": 611744,
    "id": "tt6263850"
  },
  "Captain America: Brave New World": {
    "rating": 5.6,
    "votes": 205110,
    "id": "tt14513804"
  },
  "Thunderbolts*": {
    "rating": 7.1,
    "votes": 326452,
    "id": "tt20969586"
  },
  "The Fantastic Four: First Steps": {
    "rating": 6.8,
    "votes": 313067,
    "id": "tt10676052"
  },
  "Spider-Man: Brand New Day": {
    "rating": 7.8,
    "votes": 435707,
    "id": "tt22084616"
  },
  "Avengers: Doomsday": {
    "rating": 6.7,
    "votes": 201220,
    "id": "tt21357150"
  }
};
