import "./style.css";
export const metadata = {
  title: "LIFE OS",
  description: "Your personal calendar and daily planner",
};
export const viewport = { themeColor: "#402318" };
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
