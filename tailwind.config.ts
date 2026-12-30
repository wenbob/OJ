import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#192b35",
          900: "#203542",
          800: "#324653",
          700: "#415661",
          600: "#566572",
        },
        linen: "#f7f6f1",
        moss: "#6f7d45",
        clay: "#a8441b",
        steel: "#285777",
      },
      boxShadow: {
        line: "inset 0 -1px 0 rgba(22, 23, 19, 0.12)",
      },
    },
  },
  plugins: [],
};

export default config;
