// The Kwisatz connection on the page: destination choice (default local relay, or explicit LAN relay), the owner's
// token setup, a connection test button and the bounded journal.

import { defineFacet, type Static, Translations } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	CheckIcon,
	ChoiceRow,
	ComputerIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	HistoryIcon,
	InputRow,
	KeyIcon,
	LanIcon,
	PlugConnectIcon,
	RowHeading,
	RowList,
	RowNote,
	TextRow,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { Connection, Mode, StatusAnswer, view } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./web.module.css";

type Probe = Static<typeof StatusAnswer>;
type Destination = Static<typeof Mode>;

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, Connection, {
		title: messages.message("title"),
		icon: LanIcon,
		configuration: true,
		views: [
			{
				id: view,
				title: messages.message("view"),
				area: "main",
				component: Screen,
				read: ["configured", "mode", "lanIp", "history"],
			},
		],
	});
});

/** The Kwisatz connection: destination, token setup for the owner, the test button and the journal. */
function Screen({ held }: ThingViewProps<typeof Connection, readonly ["configured", "mode", "lanIp", "history"]>) {
	const { t } = useMessages(messages);
	const setup = held.can.setup;
	const read = held.can.read;
	const action = useAction(held);
	const [mode, setMode] = useState<Destination>(held.data.mode);
	const [lanIp, setLanIp] = useState(held.data.lanIp);
	const [token, setToken] = useState("");
	const [saved, setSaved] = useState(false);
	const [probe, setProbe] = useState<Probe | undefined>(undefined);
	const [journal, setJournal] = useState(false);
	const save = () => {
		if (setup === undefined || action.pending || token.trim() === "") return;
		if (mode === "lan" && lanIp.trim() === "") return;
		setSaved(false);
		setProbe(undefined);
		const input = mode === "lan" ? { mode, lanIp: lanIp.trim(), token } : { mode, token };
		action.run(async (ctx) => {
			const result = await setup.configure(input, ctx);
			setToken("");
			setLanIp(lanIp.trim());
			setSaved(true);
			return result;
		});
	};
	const test = () => {
		if (read === undefined || action.pending) return;
		setProbe(undefined);
		action.run(async (ctx) => {
			const result = await read.status({}, ctx);
			setProbe(result);
			return result;
		});
	};
	let probeText: string | undefined;
	if (probe !== undefined) {
		if (probe.ok) {
			probeText =
				probe.data.connected && probe.data.database ? t("testOk", probe.data.version) : t("testDegraded");
		} else {
			switch (probe.error) {
				case "OFFLINE":
					probeText = t("errorOffline");
					break;
				case "BUSY":
					probeText = t("errorBusy");
					break;
				case "TIMEOUT":
					probeText = t("errorTimeout");
					break;
				case "INVALID":
					probeText = t("errorInvalid");
					break;
				case "FORBIDDEN":
					probeText = t("errorForbidden");
					break;
				case "DB_ERROR":
					probeText = t("errorDb");
					break;
				case "TOO_LARGE":
					probeText = t("errorTooLarge");
					break;
				case "UNAUTHORIZED":
					probeText = t("errorUnauthorized");
					break;
				case "INTERNAL":
					probeText = t("errorInternal");
					break;
			}
		}
	}
	const statusNote = held.data.configured
		? held.data.mode === "lan"
			? t("configuredLan", held.data.lanIp)
			: t("configuredCloud")
		: t("notConfigured");
	return (
		<div className={styles.face} data-kwisatz-view="">
			<RowNote>{statusNote}</RowNote>
			{setup === undefined ? null : (
				<>
					<RowHeading>{t("destinationHeading")}</RowHeading>
					<RowList>
						<ChoiceRow
							Icon={ComputerIcon}
							name={t("modeCloud")}
							description={t("modeCloudNote")}
							current={mode === "cloud"}
							disabled={action.pending}
							onChoose={() => {
								setMode("cloud");
								setSaved(false);
							}}
							data={{ "data-kwisatz-mode-cloud": "" }}
						/>
						<ChoiceRow
							Icon={LanIcon}
							name={t("modeLan")}
							description={t("modeLanNote")}
							current={mode === "lan"}
							disabled={action.pending}
							onChoose={() => {
								setMode("lan");
								setSaved(false);
							}}
							data={{ "data-kwisatz-mode-lan": "" }}
						/>
					</RowList>
					{mode === "lan" ? (
						<>
							<RowList>
								<InputRow
									label={t("lanIpLabel")}
									value={lanIp}
									onChange={setLanIp}
									onSubmit={save}
									placeholder={t("lanIpPlaceholder")}
									data={{ "data-kwisatz-lan-ip": "" }}
								/>
							</RowList>
							<RowNote>{t("lanIpNote")}</RowNote>
						</>
					) : null}
					<RowHeading>{t("tokenHeading")}</RowHeading>
					<RowNote>{t("tokenNote")}</RowNote>
					<RowList>
						<InputRow
							label={t(mode === "lan" ? "tokenLabelLan" : "tokenLabelCloud")}
							value={token}
							onChange={setToken}
							onSubmit={save}
							placeholder={t("tokenPlaceholder")}
							secret
							data={{ "data-kwisatz-token": "" }}
						/>
						<ActionRow
							label={t("saveToken")}
							Icon={KeyIcon}
							disabled={action.pending || token.trim() === "" || (mode === "lan" && lanIp.trim() === "")}
							onChoose={save}
							data={{ "data-kwisatz-save": "" }}
						/>
					</RowList>
					{saved ? <RowNote Icon={CheckIcon}>{t("savedToken")}</RowNote> : null}
				</>
			)}
			{read === undefined || !held.data.configured ? null : (
				<RowList>
					<ActionRow
						label={t("testConnection")}
						Icon={PlugConnectIcon}
						disabled={action.pending}
						onChoose={test}
						data={{ "data-kwisatz-test": "" }}
					/>
				</RowList>
			)}
			{probeText === undefined ? null : (
				<RowNote Icon={probe?.ok && probe.data.connected && probe.data.database ? CheckIcon : undefined}>
					{probeText}
				</RowNote>
			)}
			<ErrorLine text={action.error} />
			<RowList>
				<ChoiceRow
					Icon={HistoryIcon}
					name={t("journal")}
					description={t("events", held.data.history.length)}
					onChoose={() => setJournal((open) => !open)}
					end={journal ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					data={{ "data-kwisatz-journal": "" }}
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
