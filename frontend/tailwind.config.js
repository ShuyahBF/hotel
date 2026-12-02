/** Charte graphique SAWALI : bleu nuit #0E1F3D, bleu électrique #1E90FF, fond clair #F8FAFC, Space Grotesk + Geist. */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        nuit: { DEFAULT: "#0E1F3D", dark: "#081226", light: "#16305c" },
        brand: { DEFAULT: "#1E90FF", light: "#2BA4FF", dark: "#1873CC" },
        selection: "#f6a35b",
      },
      fontFamily: {
        display: ['"Space Grotesk"', "sans-serif"],
        body: ['"Geist"', "Inter", "system-ui", "sans-serif"],
      },
      keyframes: {
        "fade-up": { "0%": { opacity: "0", transform: "translateY(12px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
      },
      animation: { "fade-up": "fade-up .45s ease-out both" },
    },
  },
  plugins: [],
};
