// Produce a new agency can pick in its first-time setup ("what comes to your mandi?").
// Each becomes a commodity with sensible starting values; all of them can be changed in
// Settings > Commodities. Keys are what the client sends; the client shows its own label.
const CROPS = {
  banana:      { nameEn: 'Banana',          nameHi: 'केला',          category: 'Fruit',     unit: 'Banana Crate (15kg)', weight: 15,  tare: 1.0, commission: 3.0, palledari: 7 },
  apple:       { nameEn: 'Apple',           nameHi: 'सेब',           category: 'Fruit',     unit: 'Box (20kg)',          weight: 20,  tare: 1.5, commission: 2.5, palledari: 12 },
  mango:       { nameEn: 'Mango',           nameHi: 'आम',            category: 'Fruit',     unit: 'Box (20kg)',          weight: 20,  tare: 1.5, commission: 3.0, palledari: 8 },
  pomegranate: { nameEn: 'Pomegranate',     nameHi: 'अनार',          category: 'Fruit',     unit: 'Box (20kg)',          weight: 10,  tare: 0.8, commission: 3.0, palledari: 8 },
  grapes:      { nameEn: 'Grapes',          nameHi: 'अंगूर',         category: 'Fruit',     unit: 'Box (20kg)',          weight: 8,   tare: 0.5, commission: 3.0, palledari: 6 },
  orange:      { nameEn: 'Orange / Kinnow', nameHi: 'संतरा / किन्नू', category: 'Fruit',     unit: 'Box (20kg)',          weight: 25,  tare: 1.5, commission: 3.0, palledari: 8 },
  potato:      { nameEn: 'Potato',          nameHi: 'आलू',           category: 'Vegetable', unit: 'Sack (50kg)',         weight: 50,  tare: 1.0, commission: 2.0, palledari: 10 },
  onion:       { nameEn: 'Onion',           nameHi: 'प्याज',         category: 'Vegetable', unit: 'Sack (50kg)',         weight: 50,  tare: 1.0, commission: 2.0, palledari: 8 },
  tomato:      { nameEn: 'Tomato',          nameHi: 'टमाटर',         category: 'Vegetable', unit: 'Box (20kg)',          weight: 25,  tare: 1.5, commission: 3.0, palledari: 8 },
  wheat:       { nameEn: 'Wheat',           nameHi: 'गेहूं',          category: 'Grain',     unit: 'Quintal (100kg)',     weight: 100, tare: 0.5, commission: 2.5, palledari: 15 },
  paddy:       { nameEn: 'Paddy',           nameHi: 'धान',           category: 'Grain',     unit: 'Quintal (100kg)',     weight: 100, tare: 0.5, commission: 2.5, palledari: 15 },
  pulses:      { nameEn: 'Pulses',          nameHi: 'दाल / दलहन',    category: 'Grain',     unit: 'Quintal (100kg)',     weight: 100, tare: 0.5, commission: 2.5, palledari: 15 }
};

// A name the agency typed itself ("Litchi"): plain starting values (same defaults as
// Settings > Commodities > Add, whose category list has no "Other")
const OTHER_CROP = { category: 'Fruit', unit: 'Box (20kg)', weight: 20, tare: 1.0, commission: 2.5, palledari: 10 };

module.exports = { CROPS, OTHER_CROP };
