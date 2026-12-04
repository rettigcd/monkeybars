import { EventHostBase } from "~/lib/observable";
import { type SnoopHandler, SnoopRequest } from "~/lib/snoop";
import { PicGroup } from "../models/pic-group";
import { apiTimesTouch } from "./api-times";
import { type MediaNode } from "./ig-types";

export type HandledRequest = SnoopRequest & {
	handled?: string; // the class that handled it
	batch?: PicGroup[]; // the batch of pics extracted from it, if applicable
	notHandled?: string; // if it wasn't handled, a description of what it was
};

export type BatchProducerEvents = {
	batchReceived: [batch: PicGroup[]];
};

export abstract class BasePicExtractor extends EventHostBase<BatchProducerEvents> {

	// Minification (production build) mangles class names, so `constructor.name`
	// can't be trusted for logging/labeling. Each subclass hardcodes its own name here.
	protected abstract readonly label: string;

	setBatch(batch: PicGroup[]): void {
		this.trigger("batchReceived", batch);
	}

	abstract matches( url: URL, body? : string ): boolean;

	abstract findMediaArray(json: unknown): MediaNode[];

	handleError?( err: unknown, responseText: string ): void;

	snoop:SnoopHandler = (x:SnoopRequest) => {

		const { url, body }  = x;
		if (this.matches(url, body)) {
			const handledLabel = this.getHandledLabel(x);
			apiTimesTouch(handledLabel);
			const handledRequest = x as HandledRequest;
			this.processResponse(handledRequest);
			handledRequest.handled = handledLabel;
		}
	};

	getHandledLabel(x:SnoopRequest) { void x; return this.label; }

	processResponse(x:HandledRequest): void {
		try {
			const batch: PicGroup[] = this.findMediaArray(x.json).map(PicGroup.fromMediaWithUser);
			const source = { label: this.label, detail: `${this.getHandledLabel(x)} ${x.url.pathname}` };
			for (const group of batch)
				group.source = source;
			this.setBatch( x.batch = batch );
		}
		catch (err) {
			if (this.handleError) {
				this.handleError(err, x.responseText);
				return;
			}
			console.error(`${this.label}: error parsing responseText`, err);
		}
	}
}
