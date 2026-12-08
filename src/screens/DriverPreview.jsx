import { useMemo } from "react";
import { useData } from "../store.jsx";
import { driverData } from "../lib/driver.js";
import { DriverView } from "./Driver.jsx";

/* The office preview of the driver's page, built from the data already loaded
   in the app. Nothing saves here; the driver's own link is the real thing. */
export default function DriverPreview({ id }) {
  const { truckloads, vendors, settings } = useData();
  const t = truckloads.find((x) => x.id === id);
  const data = useMemo(() => (t ? driverData(t, vendors, settings, settings.deliveryContacts?.[0]) : null), [t, vendors, settings]);
  if (!data) return <div className="p-6 text-faint">Truckload not found. <a className="underline" href="#/truckloads">Back</a></div>;
  return <DriverView data={data} progress={{}} preview backHref={`#/truckloads/${id}`} bolHref={`#/truckloads/${id}/bol`} />;
}
