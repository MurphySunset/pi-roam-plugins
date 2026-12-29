// The mark on the page: its kind's title and icon, its one view (when the place goes away, and Extend for those who
// may manage it), a mark offered among what a session makes ("+ New"), and its texts.
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	HistoryIcon,
	Recommended,
	type ThingViewProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { DEFAULT_HOURS, MarkKind, MarkView } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, MarkKind, {
		title: messages.message("kindTitle"),
		icon: HistoryIcon,
		views: [
			{
				id: MarkView,
				title: messages.message("view"),
				area: "main",
				component: MarkScreen,
				read: ["expiresAt", "hours"],
			},
		],
	});
	// A session offers a mark among what it makes ("+ New"), first: no form, so it is made at once, for the default hours.
	self.contribute(Recommended, [{ place: SessionWorkspace, kinds: [MarkKind] }]);
	self.contribute(Translations, messages.translations);
});

/** One mark: when its place goes away, and Extend by the default hours for those who may manage it. */
function MarkScreen({ held }: ThingViewProps<typeof MarkKind, ["expiresAt", "hours"]>) {
	const { expiresAt, hours } = held.data; // there: the view renders once its hold is ready
	const write = held.can.write; // undefined without Write
	const action = useAction(held);
	const { t } = useMessages(messages);
	return (
		<Stack gap="small">
			<Text data-mark-expires={expiresAt}>
				{t("goesAwayAt")} {new Date(expiresAt).toLocaleString()}
			</Text>
			<Text data-mark-hours={hours}>{t("markedFor", hours)}</Text>
			{write !== undefined && (
				<Button
					data-mark-extend
					pending={action.pending}
					onClick={() => action.run((ctx) => write.extend({ hours: DEFAULT_HOURS }, ctx))}
				>
					{t("extend")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
