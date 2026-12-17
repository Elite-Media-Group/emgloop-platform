import entry from "../portal-entry";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Loop | Contact Center client",
  robots: { index: false, follow: false },
};
export default function Page() {
  return entry("client");
}
