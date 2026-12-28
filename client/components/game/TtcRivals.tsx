export function TtcRivals({
  share,
  routes,
}: {
  share: number;
  routes: string[];
}) {
  return (
    <p>
      The TTC takes about {Math.round(share * 100)}% of these riders, mostly on{" "}
      {routes.join(", ")}.
    </p>
  );
}
