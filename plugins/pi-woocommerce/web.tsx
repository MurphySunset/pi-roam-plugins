import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ErrorLine, HistoryIcon, thingPage, type ThingViewProps, useAction } from "@earendil-works/pi-roam/v1/web";
import { Catalog, labels, view } from "./contract.ts";

export default defineFacet((_host, self) => {
  self.contribute(Translations, labels.translations);
  thingPage(self, Catalog, {
    title: labels.message("title"), icon: HistoryIcon,
    views: [{ id: view, title: labels.message("title"), area: "main", component: Screen, read: ["configured"] }],
  });
});

function Screen({ held }: ThingViewProps<typeof Catalog, ["configured"]>) {
  const setup = held.can.setup;
  const action = useAction(held);
  return <section>
    <p>www.cafes-querry.com · {held.data.configured ? "Clé enregistrée (non vérifiée)" : "Aucune clé"}</p>
    {setup && <form autoComplete="off" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      event.currentTarget.reset();
      const key = String(data.get("key"));
      const secret = String(data.get("secret"));
      action.run(ctx => setup.configure({ key, secret }, ctx));
    }}>
      <p>Propriétaire uniquement · clé WooCommerce dédiée en lecture seule</p>
      <label>Consumer key <input type="password" name="key" required pattern="ck_[a-f0-9]{40}" /></label>
      <label>Consumer secret <input type="password" name="secret" required pattern="cs_[a-f0-9]{40}" /></label>
      <button disabled={action.pending}>Enregistrer dans le coffre</button>
    </form>}
    <ErrorLine text={action.error} />
  </section>;
}
