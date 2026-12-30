import { useState } from "react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ErrorLine, HistoryIcon, thingPage, type ThingViewProps, useAction } from "@earendil-works/pi-roam/v1/web";
import { Catalog, labels, view } from "./contract.ts";

export default defineFacet((_host, self) => {
  self.contribute(Translations, labels.translations);
  thingPage(self, Catalog, {
    title: labels.message("title"), icon: HistoryIcon,
    views: [{ id: view, title: labels.message("title"), area: "main", component: Screen, read: ["configured", "queue", "history"] }],
  });
});

function Screen({ held }: ThingViewProps<typeof Catalog, ["configured", "queue", "history"]>) {
  const setup = held.can.setup;
  const action = useAction(held);
  const [verified, setVerified] = useState(false);
  return <section>
    <p>www.cafes-querry.com · {held.data.configured ? "Identifiants enregistrés" : "Non configuré"}</p>
    {setup && <>
    <h3>Compte WordPress</h3>
    <p>Propriétaire uniquement · remplace les identifiants de cet objet après vérification.</p>
    <form autoComplete="off" onSubmit={event => {
      event.preventDefault();
      setVerified(false);
      const data = new FormData(event.currentTarget);
      event.currentTarget.reset();
      const login = String(data.get("login"));
      const password = String(data.get("password"));
      action.run(async ctx => {
        const result = await setup.wordpress({ login, password }, ctx);
        setVerified(true);
        return result;
      });
    }}>
      <p><label>Identifiant WordPress <input name="login" placeholder="agent" required maxLength={60} /></label></p>
      <p><label>Mot de passe d’application <input type="password" name="password" required maxLength={128} autoComplete="new-password" /></label></p>
      <button disabled={action.pending}>Tester et enregistrer dans le coffre</button>
      {verified && <p role="status">Compte enregistré. Lecture des produits et commandes vérifiée. Écriture non testée.</p>}
    </form>
    <details><summary>Autre méthode : clés API WooCommerce</summary>
    <form autoComplete="off" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      event.currentTarget.reset();
      setVerified(false);
      const key = String(data.get("key"));
      const secret = String(data.get("secret"));
      action.run(ctx => setup.configure({ key, secret }, ctx));
    }}>
      <p>Propriétaire uniquement · clé WooCommerce dédiée en lecture/écriture</p>
      <label>Consumer key <input type="password" name="key" required pattern="ck_[a-f0-9]{40}" /></label>
      <label>Consumer secret <input type="password" name="secret" required pattern="cs_[a-f0-9]{40}" /></label>
      <button disabled={action.pending}>Enregistrer dans le coffre</button>
    </form></details></>}
    <ErrorLine text={action.error} />
    <h3>Demandes à valider · {held.data.queue.length}</h3>
    {!held.data.queue.length && <p>Aucune opération en attente.</p>}
    {held.data.queue.map(item => {
      const op = JSON.parse(item.request);
      const review = held.can.review;
      if (!review) return null;
      const expired = Date.parse(item.expires) <= Date.now();
      return <article key={item.id} style={{ border: "1px solid currentColor", padding: 12, marginBottom: 12 }}>
        <strong>{op.action} · {op.resource} {op.id ? `#${op.id}` : ""}</strong>
        <p>{item.actor} · {item.id}</p>
        <p>{expired ? "Expirée" : `Expire à ${new Date(item.expires).toLocaleTimeString()}`}</p>
        {op.resource === "refunds" && <strong>{op.data.api_refund ? "Remboursement réel via la passerelle de paiement" : "Enregistrement manuel sans virement"}</strong>}
        {op.action === "delete" && <strong>Suppression potentiellement irréversible</strong>}
        {op.action === "batch" && <strong>Lot non atomique : certaines modifications peuvent échouer.</strong>}
        {op.resource === "orders" && <strong>Peut déclencher des e-mails et des mouvements de stock.</strong>}
        <pre style={{whiteSpace:"pre-wrap", overflowWrap:"anywhere"}}>{JSON.stringify(op,null,2)}</pre>
        <button disabled={action.pending} onClick={() => action.run(ctx => review.decide({id:item.id,approve:false},ctx))}>Refuser</button>{" "}
        <button disabled={expired || action.pending} onClick={() => action.run(ctx => review.decide({id:item.id,approve:true},ctx))}>Confirmer sur la boutique</button>
      </article>;
    })}
    <details><summary>Journal · {held.data.history.length} événements</summary>
      <ol style={{overflowWrap:"anywhere"}}>{held.data.history.map((line,i) => <li key={i}>{line}</li>)}</ol>
    </details>
  </section>;
}
