// ESLint 9 flat config. Same rules as the old .eslintrc.json
// ("next/core-web-vitals"); `next lint` was removed in Next.js 16.
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

const config = [
  ...nextCoreWebVitals,
  {
    rules: {
      // New in eslint-plugin-react-hooks 7 (comes with Next 16). They flag
      // patterns that already worked under Next 14 (setting state inside an
      // effect, Date.now() during render). Kept as warnings so the upgrade
      // changes no behaviour; worth tidying separately.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
    },
  },
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts"] },
];

export default config;
