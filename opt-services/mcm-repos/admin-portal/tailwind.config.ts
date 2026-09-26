import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      screens: {
        xs: "280px",
        sm: "768px",
        md: "1024px",
        lg: "1280px",
        xl: "1500px",
        xxl: "1600px",
      },
      colors: {
        transparent: "transparent",
        current: "currentColor",
        white: "#FFFFFF",
        primary: {
          DEFAULT: "#009FC9",
          500: "#157A93",
          600: "#EFF8FF",
          700: "#BAF1FF",
          800: "#00B8E1",
          900: "#005F80",
        },
        secondary: {
          DEFAULT: "#101828",
          900: "#1C274C",
        },
        grey: {
          DEFAULT: "#F2F2F2",
          100: "#F7F7F7",
          200: "#F4FCFF",
          300: "#ECEFF0",
          400: "#D0D5DD",
          500: "#8B8B8B",
          600: "#727272",
          700: "#667085",
          800: "#475467",
          900: "#344054",
        },
        orange: "#FF9500",
        green: {
          DEFAULT: "#13A237",
          300: "#17B26A",
          400: "#34C759",
          500: "#ECFDF3",
          600: "#ABEFC6",
          700: "#E0FDB4",
          800: "#3EAF3F",
          900: "#067647",
        },
        black: {
          DEFAULT: "#000000",
          700: "#4C4C4D",
          800: "#232323",
          900: "#3C3C43",
        },
        red: {
          DEFAULT: "#D92D20",
          100: "#f8d7da",
          800: "#FFF5F4",
          900: "#FF3B30",
        },
        blue: {
          DEFAULT: "#175CD3",
          400: "#DAF6FF",
          500: "#CCECF4",
          600: "#B1DAFF",
          700: "#01B7E0",
          800: "#4E5BA6",
          900: "#363F72",
        },
        yellow: {
          DEFAULT: "#FBBC05",
          100: "#1A67E4",
        },
        purple: {
          600: "#9333ea",
          500: "#AF52DE",
        },
      },
    },
  },
  plugins: [], // Uncomment below if needed
  // plugins: [require("@tailwindcss/forms")],
};

export default config;
