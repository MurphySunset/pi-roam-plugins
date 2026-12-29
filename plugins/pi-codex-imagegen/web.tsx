// Web facet of mourey.imagegen: Image viewer, settings and translations.

import { Button, Stack } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	DrawIcon,
	ErrorLine,
	RowList,
	RowNote,
	SwitchRow,
	type ThingViewProps,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect, useState } from "react";
import {
	ImageKind,
	ImageView,
	ImagegenSettingsKind,
} from "./contract.ts";
import { messages } from "./messages.ts";

import { registerCards } from "./cards.tsx";

export default defineFacet((_host, self) => {
	registerCards(self);
	const page = { title: messages.message("image"), icon: DrawIcon };
	thingMention(self, ImageKind, page);
	thingPage(self, ImageKind, {
		...page,
		views: [
			{
				id: ImageView,
				title: page.title,
				area: "main",
				read: [] as const,
				component: ImageScreen,
			},
		],
	});
	thingPage(self, ImagegenSettingsKind, {
		title: messages.message("kindTitle"),
		icon: DrawIcon,
		views: [],
		configuration: true,
		settings: { component: ImagegenSettings },
	});
	self.contribute(Translations, messages.translations);
});

function ImagegenSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof ImagegenSettingsKind>) {
	const { t } = useMessages(messages);
	const readable = held.can.configure;
	const configure = readOnly ? undefined : readable;
	const enabled = useWatch(readable?.enabled);
	const enabledAction = useAction(held);
	if (enabled === undefined) return null;
	const error = enabledAction.error;
	return (
		<Stack gap="small">
			<RowList>
				<SwitchRow
					checked={enabled}
					description={t("enabledLine")}
					disabled={enabledAction.pending}
					label={t("enabled")}
					{...(configure && {
						onChange: (next) =>
							void enabledAction.run((ctx) =>
								configure.setEnabled({ enabled: next }, ctx),
							),
					})}
				/>
			</RowList>
			<RowNote>{t("codexNote")}</RowNote>
			{error !== undefined && <ErrorLine text={error} />}
		</Stack>
	);
}

function ImageScreen({ held, thing }: ThingViewProps<typeof ImageKind>) {
	const { t } = useMessages(messages);
	const read = held.can.read;
	const { overlap, error } = useAction(held);
	const [original, setOriginal] = useState<{
		src: string;
		name: string;
		owner: typeof read;
	}>();
	const [zoom, setZoom] = useState<number>();
	const [dimensions, setDimensions] = useState<{
		width: number;
		height: number;
	}>();
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		if (!read) return;
		let active = true;
		void overlap((ctx) => read.readImage({}, ctx)).then((result) => {
			if (!active || result.kind !== "done") return;
			const { format, data } = result.value;
			const mime = format === "svg" ? "image/svg+xml" : "image/" + format;
			setOriginal({
				src: "data:" + mime + ";base64," + data,
				name: thing + "." + format,
				owner: read,
			});
			setDimensions(undefined);
			setFailed(false);
			setZoom(undefined);
		});
		return () => {
			active = false;
		};
	}, [read, thing, overlap]);
	if (!read || !original || original.owner !== read)
		return error ? <ErrorLine text={error} /> : null;
	return (
		<div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
			<div
				style={{
					display: "flex",
					alignItems: "center",
					gap: 8,
					padding: 8,
					flexWrap: "wrap",
				}}
			>
				{dimensions ? (
					<span>
						{dimensions.width} × {dimensions.height}
					</span>
				) : null}
				<Button
					density="compact"
					aria-label={t("zoomOut")}
					onClick={() => setZoom(Math.max(25, (zoom ?? 100) - 25))}
				>
					−
				</Button>
				<Button density="compact" onClick={() => setZoom(undefined)}>
					{zoom ? zoom + "% · " : ""}
					{t("fit")}
				</Button>
				<Button
					density="compact"
					aria-label={t("zoomIn")}
					onClick={() => setZoom(Math.min(500, (zoom ?? 100) + 25))}
				>
					+
				</Button>
				<a
					style={{ color: "inherit", marginInlineStart: "auto" }}
					download={original.name}
					href={original.src}
				>
					{t("download")}
				</a>
			</div>
			<div style={{ flex: 1, overflow: "auto" }}>
				{failed ? (
					<ErrorLine text={t("failed")} />
				) : (
					<img
						alt={t("image")}
						src={original.src}
						onLoad={({ currentTarget }) =>
							setDimensions({
								width: currentTarget.naturalWidth,
								height: currentTarget.naturalHeight,
							})
						}
						onError={() => setFailed(true)}
						style={{
							display: "block",
							objectFit: "contain",
							width:
								zoom && dimensions ? (dimensions.width * zoom) / 100 : "100%",
							height: zoom ? "auto" : "100%",
							maxWidth: "none",
							margin: "auto",
						}}
					/>
				)}
			</div>
		</div>
	);
}
