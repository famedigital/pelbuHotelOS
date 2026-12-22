export type FoodMenuCategory =
  | "Bhutanese"
  | "Momo & Snacks"
  | "Breakfast"
  | "Cafe, Tea & Coffee"
  | "Indian"
  | "Chinese"
  | "Continental"
  | "Soups & Salads"
  | "Desserts";

export type MasterFoodMenuItem = {
  sku: string;
  name: string;
  category: FoodMenuCategory;
  defaultPrice: number;
  veg: boolean;
  defaultSelected?: boolean;
};

export const BHUTAN_FOOD_MENU_CATALOG: MasterFoodMenuItem[] = [
  // Bhutanese
  { sku: "BT-EMA", name: "Ema Datshi", category: "Bhutanese", defaultPrice: 320, veg: true, defaultSelected: true },
  { sku: "BT-KEWA", name: "Kewa Datshi", category: "Bhutanese", defaultPrice: 300, veg: true, defaultSelected: true },
  { sku: "BT-SHAMU", name: "Shamu Datshi", category: "Bhutanese", defaultPrice: 340, veg: true, defaultSelected: true },
  { sku: "BT-SIKAM", name: "Sikam Paa", category: "Bhutanese", defaultPrice: 480, veg: false, defaultSelected: true },
  { sku: "BT-PHAKSHA", name: "Phaksha Paa", category: "Bhutanese", defaultPrice: 460, veg: false, defaultSelected: true },
  { sku: "BT-SHAKAM", name: "Shakam Paa", category: "Bhutanese", defaultPrice: 520, veg: false, defaultSelected: true },
  { sku: "BT-JASHA", name: "Jasha Maru", category: "Bhutanese", defaultPrice: 420, veg: false, defaultSelected: true },
  { sku: "BT-JASHA-SHAMU", name: "Jasha Tshoem", category: "Bhutanese", defaultPrice: 440, veg: false },
  { sku: "BT-HOENTAY", name: "Hoentay (Buckwheat Dumplings)", category: "Bhutanese", defaultPrice: 350, veg: true },
  { sku: "BT-GOEP", name: "Goep (Spicy Tripe)", category: "Bhutanese", defaultPrice: 420, veg: false },
  { sku: "BT-SHAKAM-DATSHI", name: "Shakam Datshi", category: "Bhutanese", defaultPrice: 500, veg: false },
  { sku: "BT-EZAY", name: "Ezay (Chili Relish)", category: "Bhutanese", defaultPrice: 120, veg: true, defaultSelected: true },
  { sku: "BT-REDRICE", name: "Bhutanese Red Rice", category: "Bhutanese", defaultPrice: 150, veg: true, defaultSelected: true },
  { sku: "BT-WHITERICE", name: "Steamed White Rice", category: "Bhutanese", defaultPrice: 120, veg: true, defaultSelected: true },
  { sku: "BT-SUJA", name: "Suja (Butter Tea)", category: "Bhutanese", defaultPrice: 110, veg: true, defaultSelected: true },
  { sku: "BT-PUTA", name: "Buckwheat Puta", category: "Bhutanese", defaultPrice: 320, veg: true },

  // Momo & Snacks
  { sku: "SN-MOMO-VEG", name: "Veg Momo (8 pcs)", category: "Momo & Snacks", defaultPrice: 220, veg: true, defaultSelected: true },
  { sku: "SN-MOMO-CHK", name: "Chicken Momo (8 pcs)", category: "Momo & Snacks", defaultPrice: 280, veg: false, defaultSelected: true },
  { sku: "SN-MOMO-PORK", name: "Pork Momo (8 pcs)", category: "Momo & Snacks", defaultPrice: 300, veg: false },
  { sku: "SN-MOMO-BEEF", name: "Beef Momo (8 pcs)", category: "Momo & Snacks", defaultPrice: 300, veg: false },
  { sku: "SN-MOMO-FRY", name: "Fried Veg / Chicken Momo", category: "Momo & Snacks", defaultPrice: 310, veg: false },
  { sku: "SN-KOTHEY", name: "Kothey Momo", category: "Momo & Snacks", defaultPrice: 320, veg: false },
  { sku: "SN-FRIES", name: "French Fries", category: "Momo & Snacks", defaultPrice: 200, veg: true, defaultSelected: true },
  { sku: "SN-PEANUT", name: "Peanut Masala / Sadheko", category: "Momo & Snacks", defaultPrice: 180, veg: true, defaultSelected: true },
  { sku: "SN-CHK-CHILLI", name: "Chicken Chilli", category: "Momo & Snacks", defaultPrice: 390, veg: false, defaultSelected: true },
  { sku: "SN-PORK-CHILLI", name: "Pork Chilli", category: "Momo & Snacks", defaultPrice: 410, veg: false },
  { sku: "SN-PANEER-CHILLI", name: "Paneer Chilli", category: "Momo & Snacks", defaultPrice: 360, veg: true },
  { sku: "SN-PAKORA", name: "Mixed Veg Pakora", category: "Momo & Snacks", defaultPrice: 220, veg: true },

  // Breakfast
  { sku: "BF-CONT", name: "Continental Breakfast", category: "Breakfast", defaultPrice: 450, veg: true, defaultSelected: true },
  { sku: "BF-AMER", name: "American Breakfast", category: "Breakfast", defaultPrice: 550, veg: false, defaultSelected: true },
  { sku: "BF-EGG-ORDER", name: "Eggs to Order (Omelette / Fried / Boiled)", category: "Breakfast", defaultPrice: 220, veg: false, defaultSelected: true },
  { sku: "BF-PANCAKE", name: "Pancakes with Honey / Syrup", category: "Breakfast", defaultPrice: 280, veg: true },
  { sku: "BF-PARATHA", name: "Aloo Paratha with Curd & Pickle", category: "Breakfast", defaultPrice: 260, veg: true, defaultSelected: true },
  { sku: "BF-POORI", name: "Poori Bhaji", category: "Breakfast", defaultPrice: 260, veg: true },
  { sku: "BF-TOAST", name: "Toast with Butter & Jam", category: "Breakfast", defaultPrice: 150, veg: true, defaultSelected: true },

  // Cafe, Tea & Coffee
  { sku: "CF-MILK-TEA", name: "Milk Tea / Masala Chai", category: "Cafe, Tea & Coffee", defaultPrice: 90, veg: true, defaultSelected: true },
  { sku: "CF-BLK-TEA", name: "Black / Green / Lemon Tea", category: "Cafe, Tea & Coffee", defaultPrice: 80, veg: true, defaultSelected: true },
  { sku: "CF-HOT-MILK", name: "Hot Milk", category: "Cafe, Tea & Coffee", defaultPrice: 100, veg: true },
  { sku: "CF-AMERICANO", name: "Americano / Black Coffee", category: "Cafe, Tea & Coffee", defaultPrice: 150, veg: true, defaultSelected: true },
  { sku: "CF-CAPPUCCINO", name: "Cappuccino / Latte", category: "Cafe, Tea & Coffee", defaultPrice: 210, veg: true, defaultSelected: true },
  { sku: "CF-HOT-CHOC", name: "Hot Chocolate", category: "Cafe, Tea & Coffee", defaultPrice: 220, veg: true },
  { sku: "CF-LEMON-HONEY", name: "Hot Lemon Honey Ginger", category: "Cafe, Tea & Coffee", defaultPrice: 140, veg: true },

  // Indian
  { sku: "IN-DAL-TADKA", name: "Dal Tadka / Dal Fry", category: "Indian", defaultPrice: 260, veg: true, defaultSelected: true },
  { sku: "IN-DAL-MAKHANI", name: "Dal Makhani", category: "Indian", defaultPrice: 320, veg: true },
  { sku: "IN-PANEER-BM", name: "Paneer Butter Masala", category: "Indian", defaultPrice: 380, veg: true, defaultSelected: true },
  { sku: "IN-MIX-VEG", name: "Mixed Vegetable Curry", category: "Indian", defaultPrice: 290, veg: true, defaultSelected: true },
  { sku: "IN-ALOO-GOBI", name: "Aloo Gobi / Aloo Jeera", category: "Indian", defaultPrice: 260, veg: true },
  { sku: "IN-CHK-CURRY", name: "Chicken Curry (Home Style)", category: "Indian", defaultPrice: 410, veg: false, defaultSelected: true },
  { sku: "IN-CHK-BUTTER", name: "Butter Chicken", category: "Indian", defaultPrice: 460, veg: false, defaultSelected: true },
  { sku: "IN-ROTI", name: "Tawa Roti / Chapati (2 pcs)", category: "Indian", defaultPrice: 80, veg: true, defaultSelected: true },
  { sku: "IN-NAAN", name: "Plain / Butter Naan", category: "Indian", defaultPrice: 110, veg: true },
  { sku: "IN-JEERA-RICE", name: "Jeera Rice", category: "Indian", defaultPrice: 180, veg: true },
  { sku: "IN-BIRYANI-CHK", name: "Chicken Biryani", category: "Indian", defaultPrice: 440, veg: false },
  { sku: "IN-BIRYANI-VEG", name: "Veg Biryani", category: "Indian", defaultPrice: 340, veg: true },

  // Chinese
  { sku: "CN-FRIED-VEG", name: "Veg Fried Rice", category: "Chinese", defaultPrice: 260, veg: true, defaultSelected: true },
  { sku: "CN-FRIED-CHK", name: "Chicken Fried Rice", category: "Chinese", defaultPrice: 320, veg: false, defaultSelected: true },
  { sku: "CN-NOODLES-VEG", name: "Veg Chowmein / Noodles", category: "Chinese", defaultPrice: 250, veg: true, defaultSelected: true },
  { sku: "CN-NOODLES-CHK", name: "Chicken Chowmein / Noodles", category: "Chinese", defaultPrice: 320, veg: false, defaultSelected: true },
  { sku: "CN-THUKPA-VEG", name: "Veg Thukpa", category: "Chinese", defaultPrice: 260, veg: true, defaultSelected: true },
  { sku: "CN-THUKPA-CHK", name: "Chicken Thukpa", category: "Chinese", defaultPrice: 320, veg: false },
  { sku: "CN-MANCHURIAN", name: "Veg Manchurian", category: "Chinese", defaultPrice: 300, veg: true },

  // Continental
  { sku: "CT-PASTA-VEG", name: "Veg Pasta (Red / White Sauce)", category: "Continental", defaultPrice: 360, veg: true },
  { sku: "CT-PASTA-CHK", name: "Chicken Pasta (Alfredo / Arrabbiata)", category: "Continental", defaultPrice: 420, veg: false },
  { sku: "CT-SANDWICH", name: "Club Sandwich (Veg / Chicken)", category: "Continental", defaultPrice: 320, veg: false },
  { sku: "CT-GRILLED-CHK", name: "Grilled Chicken with Veg & Mash", category: "Continental", defaultPrice: 540, veg: false },
  { sku: "CT-TROUT", name: "Pan-Seared Local Trout", category: "Continental", defaultPrice: 680, veg: false },

  // Soups & Salads
  { sku: "SP-TOMATO", name: "Cream of Tomato Soup", category: "Soups & Salads", defaultPrice: 190, veg: true },
  { sku: "SP-MANCHOW", name: "Hot & Sour / Manchow Soup", category: "Soups & Salads", defaultPrice: 210, veg: true },
  { sku: "SP-GREEN-SALAD", name: "Fresh Green Salad", category: "Soups & Salads", defaultPrice: 180, veg: true, defaultSelected: true },

  // Desserts
  { sku: "DS-GULAB", name: "Gulab Jamun (2 pcs)", category: "Desserts", defaultPrice: 160, veg: true },
  { sku: "DS-ICE-CREAM", name: "Ice Cream Scoop (Vanilla / Choc)", category: "Desserts", defaultPrice: 180, veg: true },
  { sku: "DS-FRUIT", name: "Seasonal Fresh Fruit Platter", category: "Desserts", defaultPrice: 240, veg: true, defaultSelected: true },
];
