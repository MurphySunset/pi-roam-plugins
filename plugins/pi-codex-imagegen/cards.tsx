import { useEffect, useRef, useState } from "react";
import { Button, Stack } from "@earendil-works/elanor-react";
import {
	agentTool,
	type FacetSelf,
	type ThingId,
	lastName,
} from "@earendil-works/pi-roam/v1";
import {
	useSessionSide,
	type CardCall,
	PathChip,
	type ItemCall,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import {
	useAction,
	useMessages,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { ImageKind, type ImageId, ImagegenSettingsKind } from "./contract.ts";
import { messages } from "./messages.ts";

function imageResults(call: ItemCall, key: "paths" | "ids" = "paths") {
	const data = call.subject ?? call.details;
	if (
		call.status !== "done" ||
		!data ||
		typeof data !== "object" ||
		Array.isArray(data) ||
		!Array.isArray(data[key])
	)
		return [];
	return data[key].filter(
		(path): path is string => typeof path === "string" && path.length > 0,
	);
}

function exporting(call: CardCall) {
	return (
		call.args.kind === "object" && call.args.value["export_path"] !== undefined
	);
}
function options(call: CardCall) {
	return (
		call.args.kind === "object" &&
		call.args.value["prompt"] === undefined &&
		call.args.value["export_path"] === undefined
	);
}

export function registerCards(self: FacetSelf) {
	toolCard(self, agentTool(ImagegenSettingsKind.name, "imagegen"), {
		describe: (call) => ({
			kind: "file",
			verb: messages.message(
				exporting(call) ? "exported" : options(call) ? "help" : "created",
			),
		}),
		running: (call) => ({
			kind: "file",
			verb: messages.message(
				exporting(call)
					? "exporting"
					: options(call)
						? "checking"
						: "generating",
			),
		}),
		standalone: (args) =>
			args.kind === "cut" || typeof args.value["prompt"] === "string",
		item: InlineImages,
		hasResult: (call) =>
			imageResults(call).length > 0 || imageResults(call, "ids").length > 0,
		result: SavedImages,
	});
}

function SavedImages({ call }: { call: ItemCall }) {
	const side = useSessionSide();
	const { t } = useMessages(messages);
	return (
		<Stack align="start" gap="xxSmall">
			{imageResults(call, "ids").map((id, index) => (
				<Button
					key={id}
					density="compact"
					disabled={!side}
					onClick={() => side?.open(id as ThingId)}
				>
					{t("openImage")} {index + 1}
				</Button>
			))}
			{imageResults(call).map((path) => (
				<PathChip key={path} path={path} label={lastName(path)} />
			))}
		</Stack>
	);
}

function InlineImages({ call }: { call: ItemCall }) {
	const ids = imageResults(call, "ids");
	if (!ids.length) return <SavedImages call={call} />;
	return (
		<>
			{ids.map((id) => (
				<Preview key={id} call={call} id={id as ImageId} />
			))}
		</>
	);
}
const NO_STATE = [] as const;
function Preview({ call, id }: { call: ItemCall; id: ImageId }) {
	const anchor = useRef<HTMLDivElement>(null);
	const [visible, show] = useState(false);
	useEffect(() => {
		if (!anchor.current || !window.IntersectionObserver) {
			show(true);
			return;
		}
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) {
					show(true);
					observer.disconnect();
				}
			},
			{ rootMargin: "500px" },
		);
		observer.observe(anchor.current);
		return () => observer.disconnect();
	}, []);
	const hold = useThing(
		ImageKind,
		call.session,
		visible ? id : undefined,
		NO_STATE,
	);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const read = held?.can.read;
	const { overlap } = useAction(held);
	const side = useSessionSide();
	const { t } = useMessages(messages);
	const [image, setImage] = useState<{ owner: typeof read; src: string }>();
	useEffect(() => {
		if (!read) {
			setImage(undefined);
			return;
		}
		let active = true;
		void overlap((ctx) => read.readImage({}, ctx)).then((result) => {
			if (active && result.kind === "done" && result.value.format === "png")
				setImage({
					owner: read,
					src: "data:image/png;base64," + result.value.data,
				});
		});
		return () => {
			active = false;
		};
	}, [read, overlap]);
	const src = read && image?.owner === read ? image.src : undefined;
	return (
		<div ref={anchor} style={{ width: "min(100%, 400px)", marginBlock: 8 }}>
			<button
				type="button"
				aria-label={t("openImage")}
				onClick={() => side?.open(id as ThingId)}
				disabled={!side}
				style={{
					cursor: "zoom-in",
					padding: 0,
					border: 0,
					color: "inherit",
					background: "none",
					display: "block",
					width: "100%",
				}}
			>
				{src ? (
					<img
						alt={t("created")}
						src={src}
						onError={() => setImage(undefined)}
						style={{
							display: "block",
							width: "100%",
							height: "auto",
							maxHeight: "min(55vh,420px)",
							objectFit: "contain",
							objectPosition: "left",
							borderRadius: 12,
						}}
					/>
				) : (
					<span>{t("openImage")}</span>
				)}
			</button>
			{src && (
				<a
					style={{
						display: "inline-block",
						marginTop: 6,
						color: "inherit",
						fontSize: "0.85em",
					}}
					href={src}
					download={id + ".png"}
				>
					↓ {t("download")} · PNG
				</a>
			)}
		</div>
	);
}
