import entry from "../portal-entry";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Loop | Contact Center agent",
  robots: { index: false, follow: false },
};
export default function Page() {
  return entry("agent");
}
