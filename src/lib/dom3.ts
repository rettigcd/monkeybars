export type ChildLike =
	| string
	| number
	| boolean
	| null
	| undefined
	| Node	// includes HTMLElement
	| ElementBuilder<HTMLElement>;

type SafePropKey<T extends HTMLElement> = Exclude<keyof T, "data">;

export class ElementBuilder<T extends HTMLElement> {
	public constructor(public readonly el: T) {}

	css(style: Partial<CSSStyleDeclaration>): this {
		Object.assign(this.el.style, style);
		return this;
	}

	txt(): string | null;
	txt(value: string | null | undefined): this;
	txt(value?: string | null | undefined): this | string | null {
		if (arguments.length === 0) return this.el.textContent;
		this.el.textContent = value ?? "";
		return this;
	}

	html(): string;
	html(value: string | null | undefined): this;
	html(value?: string | null | undefined): this | string {
		if (arguments.length === 0)
			return this.el.innerHTML;
		this.el.innerHTML = value ?? "";
		return this;
	}

	prop<K extends SafePropKey<T>>(name: K): T[K];
	prop<K extends SafePropKey<T>>(name: K, value: T[K]): this;
	prop<K extends SafePropKey<T>>(name: K, value?: T[K]): this | T[K] {
		if (arguments.length === 1)
			return this.el[name];
		this.el[name] = value as T[K];
		return this;
	}

	// null/undefined removes the attribute - for on/off attributes like disabled,
	// any value (even "") means on. Use attr(name, "") to set it present-but-empty.
	attr(name: string): string | null;
	attr(name: string, value: string | null | undefined): this;
	attr(name: string, value?: string | null | undefined): this | string | null {
		if (arguments.length === 1)
			return this.el.getAttribute(name);
		if (value == null)
			this.el.removeAttribute(name);
		else
			this.el.setAttribute(name, value);
		return this;
	}

	addClass(...names: string[]): this {
		this.el.classList.add(...names);
		return this;
	}

	removeClass(name: string): this {
		this.el.classList.remove(name);
		return this;
	}

	toggleClass(name: string, force?: boolean): this {
		this.el.classList.toggle(name, force);
		return this;
	}

	data(key: string): string | undefined;
	data(key: string, value: string | null | undefined): this;
	data(key: string, value?: string | null | undefined): this | string | undefined {
		if (arguments.length === 1)
			return this.el.dataset[key];
		if (value == null)
			delete this.el.dataset[key]; // removes data-*, matching attr()
		else
			this.el.dataset[key] = value;
		return this;
	}

	// Known event names give the handler the right event type: on('keydown', e => e.key) gets a KeyboardEvent.
	on<K extends keyof HTMLElementEventMap>(
		eventName: K,
		handler: (this: T, event: HTMLElementEventMap[K]) => void,
		options?: boolean | AddEventListenerOptions,
	): this;
	on(
		eventName: string,
		handler: EventListenerOrEventListenerObject,
		options?: boolean | AddEventListenerOptions,
	): this;
	on(
		eventName: string,
		handler: EventListenerOrEventListenerObject,
		options?: boolean | AddEventListenerOptions,
	): this {
		this.el.addEventListener(eventName, handler, options);
		return this;
	}

	off<K extends keyof HTMLElementEventMap>(
		eventName: K,
		handler: (this: T, event: HTMLElementEventMap[K]) => void,
		options?: boolean | EventListenerOptions,
	): this;
	off(
		eventName: string,
		handler: EventListenerOrEventListenerObject,
		options?: boolean | EventListenerOptions,
	): this;
	off(
		eventName: string,
		handler: EventListenerOrEventListenerObject,
		options?: boolean | EventListenerOptions,
	): this {
		this.el.removeEventListener(eventName, handler, options);
		return this;
	}

	appendTo(host: Node): this {
		host.appendChild(this.el);
		return this;
	}

	// null, undefined, true and false render nothing, so `cond && $('span')` is safe when cond
	// is a boolean. A number is rendered: `count && ...` shows "0" - use `count > 0 && ...`.
	// To show a boolean as text, convert it: String(flag).
	withChildren(...children: ChildLike[]): this {
		this.el.append(
			...children
				.filter(x => x != null && typeof x !== "boolean")
				.map(x => x instanceof ElementBuilder ? x.el : x instanceof Node ? x : String(x))
		);
		return this;
	}

	do(action: (element: T) => void): this {
		action(this.el);
		return this;
	}
}

// sig1:   const div = $('div');
// sig2:   const wrapped = $(document.createElement("input"));
export function $<K extends keyof HTMLElementTagNameMap>(tagName: K): ElementBuilder<HTMLElementTagNameMap[K]>;
export function $<T extends HTMLElement>(element: T): ElementBuilder<T>;
export function $(value: keyof HTMLElementTagNameMap | HTMLElement) {
	return new ElementBuilder(typeof value === "string" ? document.createElement(value) : value);
}

export function $q<T extends Element = HTMLElement>(css: string): T | null {
	return document.querySelector<T>(css);
}

export function $qAll<T extends Element = HTMLElement>(css: string): T[] {
	return [...document.querySelectorAll<T>(css)];
}

// Promise that waits for element to become available, then returns it.
// throws if not found
export async function $qAsync<T extends Element = HTMLElement>(cssSelector: string, timeout = 10000): Promise<T> {
	const element = await $qAsync2<T>(cssSelector,timeout);
	if(element === undefined)
		throw new Error(`timeout searching for ${cssSelector}`);
	return element;
}

// returns undefined instead of throwing.
export function $qAsync2<T extends Element = HTMLElement>(cssSelector: string, timeout = 10000): Promise<T|undefined> {
	return new Promise<T|undefined>((resolve) => {
		// check now - don't make an element that's already there wait for the first tick
		const existing = document.querySelector<T>(cssSelector);
		if (existing != null) {
			resolve(existing);
			return;
		}

		const step = 500;
		const timerId = window.setInterval(() => {
			const el = document.querySelector<T>(cssSelector);
			timeout -= step;
			if (el != null)
				resolve(el);
			else if ( timeout<= 0)
				resolve(undefined);
			else
				return;
			clearInterval(timerId);
		}, step);
	});
}


// Sets an image's src and waits for it to load.
// Uses add/removeEventListener so handlers others attached to the img are left alone.
export function loadImgSrcAsync( img: HTMLImageElement, src: string, timeoutMs: number = 1000 ): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		// If something sets a new src before this one loads, the load/error that follows is for
		// that other src - don't report it as ours.
		const superseded = () => img.src !== expectedSrc;
		const onLoad = () => { cleanup(); if (superseded()) reject(new Error(`Image src changed before ${src} loaded`)); else resolve(); };
		const onError = (event: Event) => { cleanup(); if (superseded()) reject(new Error(`Image src changed before ${src} loaded`)); else reject(event); };
		const timerId = window.setTimeout(() => { cleanup(); reject(new Error("Image load timeout")); }, timeoutMs);
		const cleanup = () => {
			clearTimeout(timerId);
			img.removeEventListener("load", onLoad);
			img.removeEventListener("error", onError);
		};

		img.addEventListener("load", onLoad);
		img.addEventListener("error", onError);
		img.src = src;
		const expectedSrc = img.src; // resolved to an absolute URL, so compare against this, not src
	});
}

export function addStyleSheet(cssText:string):void {
	$("style")
		.attr("type", "text/css")
		.txt(cssText)
		.appendTo(document.head);
}
