export default {
  output: "export",
  ...(process.env.LIFE_HOSTING_BUILD === "1"
    ? { distDir: "firebase-out" }
    : {}),
  devIndicators: false,
  experimental: { cpus: 2 },
};
