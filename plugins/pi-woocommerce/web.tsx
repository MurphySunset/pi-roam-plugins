// The WooCommerce plugin on the page: the catalogue thing's view (the WordPress account and the journal, drawn with
// the page's rows) and the form of the approval request a person answers before a sensitive operation runs.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, type Static, Translations } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	CheckIcon,
	ChoiceRow,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	HistoryIcon,
	InputRow,
	KeyIcon,
	requestForm,
	RowHeading,
	RowList,
	RowNote,
	type RequestFormProps,
	thingPage,
	TextRow,
	type ThingViewProps,
	useAction,
	useMessages,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { Catalog, view, WooApproval } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./web.module.css";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, Catalog, {
		title: messages.message("title"),
		icon: HistoryIcon,
		views: [
			{
				id: view,
				title: messages.message("view"),
				area: "main",
				component: Screen,
				read: ["configured", "history"],
			},
		],
	});
	requestForm(self, WooApproval, ApprovalForm, { title: messages.message("requestTitle"), icon: WarningIcon });
});

/** The catalogue thing: the WordPress account (its owner's to set) and the journal of the shop's operations. */
function Screen({ held }: ThingViewProps<typeof Catalog, readonly ["configured", "history"]>) {
	const { t } = useMessages(messages);
	const setup = held.can.setup;
	const action = useAction(held);
	const [login, setLogin] = useState("");
	const [password, setPassword] = useState("");
	const [key, setKey] = useState("");
	const [secret, setSecret] = useState("");
	const [advanced, setAdvanced] = useState(false);
	const [journal, setJournal] = useState(false);
	const [saved, setSaved] = useState<"wordpress" | "keys" | undefined>(undefined);
	const saveWordpress = () => {
		if (setup === undefined || action.pending || login.trim() === "" || password === "") return;
		setSaved(undefined);
		action.run(async ctx => {
			const result = await setup.wordpress({ login, password }, ctx);
			setLogin("");
			setPassword("");
			setSaved("wordpress");
			return result;
		});
	};
	const saveKeys = () => {
		if (setup === undefined || action.pending || key === "" || secret === "") return;
		setSaved(undefined);
		action.run(async ctx => {
			const result = await setup.configure({ key, secret }, ctx);
			setKey("");
			setSecret("");
			setSaved("keys");
			return result;
		});
	};
	return (
		<div className={styles.face} data-woo-view="">
			<RowNote>{t(held.data.configured ? "connected" : "notConfigured")}</RowNote>
			{setup === undefined ? null : (
				<>
					<RowHeading>{t("account")}</RowHeading>
					<RowNote>{t("accountNote")}</RowNote>
					<RowList>
						<InputRow
							label={t("login")}
							value={login}
							onChange={setLogin}
							onSubmit={saveWordpress}
							placeholder={t("loginPlaceholder")}
							data={{ "data-woo-login": "" }}
						/>
						<InputRow
							label={t("appPassword")}
							value={password}
							onChange={setPassword}
							onSubmit={saveWordpress}
							placeholder={t("appPasswordPlaceholder")}
							secret
							data={{ "data-woo-password": "" }}
						/>
						<ActionRow
							label={t("testAndSave")}
							Icon={KeyIcon}
							disabled={action.pending || login.trim() === "" || password === ""}
							onChoose={saveWordpress}
							data={{ "data-woo-save": "" }}
						/>
					</RowList>
					{saved === "wordpress" ? <RowNote Icon={CheckIcon}>{t("savedWordpress")}</RowNote> : null}
					<RowList>
						<ChoiceRow
							Icon={undefined}
							name={t("otherMethod")}
							onChoose={() => setAdvanced(open => !open)}
							end={advanced ? <ExpandLessIcon /> : <ExpandMoreIcon />}
							data={{ "data-woo-advanced": "" }}
						/>
					</RowList>
					{advanced ? (
						<>
							<RowNote>{t("keysNote")}</RowNote>
							<RowList>
								<InputRow
									label={t("consumerKey")}
									value={key}
									onChange={setKey}
									onSubmit={saveKeys}
									placeholder={t("consumerKeyPlaceholder")}
									secret
									data={{ "data-woo-key": "" }}
								/>
								<InputRow
									label={t("consumerSecret")}
									value={secret}
									onChange={setSecret}
									onSubmit={saveKeys}
									placeholder={t("consumerSecretPlaceholder")}
									secret
									data={{ "data-woo-secret": "" }}
								/>
								<ActionRow
									label={t("saveVault")}
									Icon={KeyIcon}
									disabled={action.pending || key === "" || secret === ""}
									onChoose={saveKeys}
									data={{ "data-woo-save-keys": "" }}
								/>
							</RowList>
							{saved === "keys" ? <RowNote Icon={CheckIcon}>{t("savedKeys")}</RowNote> : null}
						</>
					) : null}
				</>
			)}
			<ErrorLine text={action.error} />
			<RowList>
				<ChoiceRow
					Icon={HistoryIcon}
					name={t("journal")}
					description={t("events", held.data.history.length)}
					onChoose={() => setJournal(open => !open)}
					end={journal ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					data={{ "data-woo-journal": "" }}
				/>
			</RowList>
			{journal ? (
				held.data.history.length === 0 ? (
					<RowNote>{t("noEvents")}</RowNote>
				) : (
					<RowList>
						{held.data.history.map((line, index) => (
							<TextRow key={index} text={line} empty="" whole />
						))}
					</RowList>
				)
			) : null}
		</div>
	);
}

type ApprovalProps = RequestFormProps<Static<typeof WooApproval.input>, Static<typeof WooApproval.answer>>;

/** A sensitive operation: its warnings and request, then confirm on the shop or refuse. */
function ApprovalForm({ input, compact, openSheet, canAnswer, pending, failed, answer, decline }: ApprovalProps) {
	const { t } = useMessages(messages);
	if (!canAnswer) return null;
	return (
		<Stack align="stretch" gap="small">
			{input.warning === "" ? null : <Text className={styles.warning}>{input.warning}</Text>}
			{compact ? null : <pre className={styles.payload}>{input.payload}</pre>}
			{failed ? <ErrorLine text={t("answerFailed")} /> : null}
			<Stack align="end">
				<Stack align="center" direction="row" gap="small" wrap="wrap">
					{compact ? (
						<Button density="compact" hierarchy="tertiary" onClick={openSheet}>
							{t("details")}
						</Button>
					) : null}
					<Button disabled={pending} hierarchy="tertiary" onClick={() => void decline()} type="button">
						{t("refuse")}
					</Button>
					<Button disabled={pending} hierarchy="primary" onClick={() => void answer({ allow: true })}>
						{t("confirmShop")}
					</Button>
				</Stack>
			</Stack>
		</Stack>
	);
}
