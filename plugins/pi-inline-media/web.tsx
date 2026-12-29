import {
	defineFacet,
	resolvedPath,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import type {
	ConversationKey,
	Location,
} from "@earendil-works/pi-roam/v1/harness";
import { Files } from "@earendil-works/pi-roam/v1/files";
import {
	Components,
	componentOf,
	useAction,
	useHeld,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	AnswerFoot,
	type AnswerFootProps,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { images } from "./images.ts";

export default defineFacet((_host, self) => {
	self.contribute(Components, [
		componentOf(AnswerFoot, Foot, { replaces: true }),
	]);
});
function Foot(props: AnswerFootProps) {
	const files = props.answer.markdown.includes("![")
		? images(props.answer.markdown)
		: undefined;
	return (
		<>
			{files?.size ? <Gallery key={props.answer.key} files={files} /> : null}
			<props.BuiltIn {...props} />
		</>
	);
}
type Place = { session: SessionId; conversation: ConversationKey };
function Gallery({ files }: { files: Map<string, string> }) {
	const root = useRef<HTMLDivElement>(null);
	const [place, set] = useState<Place>();
	useEffect(() => {
		const node = root.current;
		// AnswerFoot has no session prop in 1.12. Read only the enclosing Pi frame; never infer a global machine.
		const session =
			node
				?.closest("[data-coding-session],[data-transcript-session]")
				?.getAttribute("data-coding-session") ??
			node
				?.closest("[data-transcript-session]")
				?.getAttribute("data-transcript-session");
		const conversation = node
			?.closest("[data-transcript]")
			?.getAttribute("data-transcript");
		if (!node || !session || !conversation) return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) {
					set({
						session: session as SessionId,
						conversation: conversation as ConversationKey,
					});
					observer.disconnect();
				}
			},
			{ rootMargin: "500px" },
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	return (
		<div
			ref={root}
			style={{
				display: "flex",
				flexWrap: "wrap",
				gap: 8,
				maxWidth: "100%",
				minHeight: 1,
			}}
		>
			{place && <Pictures place={place} files={files} />}
		</div>
	);
}
function Pictures({
	place,
	files,
}: {
	place: Place;
	files: Map<string, string>;
}) {
	const location = useConversationLocation(place.session, place.conversation);
	if (location.kind !== "ready" || !location.chosen) return null;
	const { folder, machine } = location.chosen;
	const base = resolvedPath(folder, ".");
	if (!base) return null;
	const prefix =
		base.replace(/[\\/]+$/, "") + (base.includes("\\") ? "\\" : "/");
	return (
		<>
			{Array.from(files, ([file, alt]) => {
				const path = resolvedPath(folder, file);
				if (!path?.startsWith(prefix)) return null;
				return (
					<Picture
						key={JSON.stringify([place.session, machine, path])}
						session={place.session}
						machine={machine}
						path={path}
						alt={alt}
					/>
				);
			})}
		</>
	);
}
const EMPTY = [] as const;
function Picture({
	session,
	machine,
	path,
	alt,
}: {
	session: SessionId;
	machine: Location["machine"];
	path: string;
	alt: string;
}) {
	const side = useSessionSide();
	const hold = useHeld(Files, { workspace: session, machine }, EMPTY);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const files = held?.plain;
	const { overlap } = useAction(held);
	const [src, set] = useState<string>();
	useEffect(() => {
		if (!files) return;
		let active = true,
			url: string | undefined;
		void overlap(async (ctx) => {
			const entry = await files.info({ path }, ctx);
			if (
				entry.kind !== "file" ||
				entry.path !== path ||
				entry.size > 16 * 1024 * 1024
			)
				return;
			const ticket = await files.download({ path, lasts: "once" }, ctx);
			const res = await fetch(ticket.url, {
				signal: ctx.abortSignal,
				redirect: "error",
			});
			if (res.ok) return await res.blob();
		}).then((r) => {
			if (
				active &&
				r.kind === "done" &&
				r.value &&
				r.value.size <= 16 * 1024 * 1024
			) {
				url = URL.createObjectURL(r.value);
				set(url);
			}
		});
		return () => {
			active = false;
			if (url) URL.revokeObjectURL(url);
		};
	}, [files, path, overlap]);
	if (!src || !files) return null;
	return (
		<button
			type="button"
			title={alt}
			onClick={() => side?.open(FilePane, { machine, path })}
			style={{
				maxWidth: "100%",
				cursor: "zoom-in",
				padding: 0,
				border: 0,
				background: "none",
			}}
		>
			<img
				src={src}
				alt={alt}
				onError={() => set(undefined)}
				style={{
					display: "block",
					borderRadius: 10,
					maxWidth: "min(100%,420px)",
					maxHeight: "min(55vh,400px)",
					objectFit: "contain",
				}}
			/>
		</button>
	);
}
