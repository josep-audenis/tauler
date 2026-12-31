import { openAgentSession } from "@tauler/agent";
import {
  type Command,
  type CommandDefinition,
  createDashboard,
  type Dashboard,
  openDashboard,
  parseDashboard,
} from "@tauler/core";
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  createHub,
  type Hub,
  type HubClient,
  type HubMessage,
  type HubOptions,
  type JoinOptions,
  joinDashboard,
  type SharedDashboard,
} from "./index.js";

const text = (id: string, x = 0, y = 0): Command => ({
  type: "widget.add",
  payload: {
    id,
    type: "text",
    title: id,
    options: { content: id },
    position: { x, y, w: 4, h: 2 },
  },
});

function sample(): Dashboard {
  const dashboard = createDashboard({ title: "Shared" });
  const result = dashboard.transaction([text("a"), text("b", 4), text("c", 8)]);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return dashboard;
}

interface Person {
  shared: SharedDashboard;
  connection: HubClient;
  /** Messages on their way to and from the hub. */
  up: string[];
  down: string[];
  rejected: string[];
  stopped: string[];
}

/** A hub and its people over queues the test delivers by hand. */
class Net {
  readonly hub: Hub;
  readonly people: Person[] = [];
  constructor(
    readonly dashboard = sample(),
    options?: HubOptions,
  ) {
    this.hub = createHub(dashboard, options);
  }

  join(options?: JoinOptions, commands: CommandDefinition[] = []): Person {
    const person = { up: [], down: [], rejected: [], stopped: [] } as unknown as Person;
    this.connect(person, options);
    const joined = joinDashboard(person.down.shift() as string, {
      send: (message) => person.up.push(message),
      name: `Person ${this.people.length + 1}`,
      color: "#1d4ed8",
      commands,
      onRejected: (errors) => person.rejected.push(...errors.map((e) => e.code)),
      onStopped: (errors) => person.stopped.push(...errors.map((e) => e.code)),
    });
    if (!joined.ok) throw new Error(JSON.stringify(joined.errors));
    person.shared = joined.value;
    this.people.push(person);
    return person;
  }

  /** A connection; again for someone who has one: what was on its way is lost. */
  connect(person: Person, options?: JoinOptions) {
    person.connection?.leave();
    person.up.length = 0;
    person.down.length = 0;
    person.connection = this.hub.join((message) => person.down.push(message), options);
  }

  settle() {
    for (let i = 0; i < 2000; i++) {
      const busy = this.people.filter((p) => p.up.length + p.down.length > 0);
      if (busy.length === 0) return;
      for (const p of busy) {
        const up = p.up.shift();
        if (up) p.connection.receive(up);
        const down = p.down.shift();
        if (down) p.shared.receive(down);
      }
    }
    throw new Error("did not settle");
  }

  /** Everyone has the hub's document. */
  agree() {
    this.settle();
    for (const { shared } of this.people) expect(shared.document).toEqual(this.dashboard.document);
  }
}

const title = (dashboard: Dashboard, id: string) => dashboard.document.widgets[id]?.title;
const place = (dashboard: Dashboard, id: string) => {
  const item = dashboard.document.layout.items.find((i) => i.widgetId === id);
  return item && [item.x, item.y];
};
const rename = (id: string, to: string): Command => ({
  type: "widget.update",
  payload: { id, changes: { title: to } },
});

describe("editing together", () => {
  it("shows a change at once here, and to the others through the hub", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    expect(anna.shared.execute(rename("a", "Sales")).ok).toBe(true);
    expect(title(anna.shared, "a")).toBe("Sales");
    expect(title(ben.shared, "a")).toBe("a");
    net.agree();
    expect(title(ben.shared, "a")).toBe("Sales");
  });

  it("keeps both of two changes made at once, and the later of two to one setting", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    anna.shared.execute(rename("a", "Anna's"));
    ben.shared.execute(rename("b", "Ben's"));
    anna.shared.execute(rename("c", "first"));
    ben.shared.execute(rename("c", "second"));
    net.agree();
    expect(title(net.dashboard, "a")).toBe("Anna's");
    expect(title(net.dashboard, "b")).toBe("Ben's");
    expect(["first", "second"]).toContain(title(net.dashboard, "c"));
    expect([...anna.rejected, ...ben.rejected]).toEqual([]);
  });

  it("gives two charts added at once ids of their own", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    const add = { type: "widget.add", payload: { type: "text", options: { content: "x" } } };
    for (const { shared } of [anna, ben]) {
      expect(shared.execute(add).ok).toBe(true);
      expect(shared.execute({ type: "widget.duplicate", payload: { id: "a" } }).ok).toBe(true);
      expect(shared.execute({ type: "page.add", payload: { title: "Page" } }).ok).toBe(true);
    }
    // Two first pages: each takes the widgets there are; whoever comes second finds pages.
    net.agree();
    expect(Object.keys(net.dashboard.document.widgets)).toHaveLength(7);
    expect(net.dashboard.document.pages).toHaveLength(2);
    expect([...anna.rejected, ...ben.rejected]).toEqual([]);
  });

  it("drops a change that no longer fits, says so, and keeps the rest", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    anna.shared.execute({ type: "widget.remove", payload: { id: "a" } });
    while (anna.up.length) anna.connection.receive(anna.up.shift() as string);
    ben.shared.execute(rename("a", "Gone"));
    ben.shared.execute(rename("b", "Kept"));
    net.agree();
    expect(ben.rejected).toEqual(["NOT_FOUND"]);
    expect(title(net.dashboard, "b")).toBe("Kept");
    // The change that did not happen is not there to undo either.
    expect(ben.shared.undo()).toBe(true);
    expect(ben.shared.canUndo).toBe(false);
  });

  it("puts in a whole document", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    expect(anna.shared.replace(createDashboard({ title: "Imported" }).document).ok).toBe(true);
    ben.shared.execute(rename("a", "x"));
    net.agree();
    expect(net.dashboard.document.metadata.title).toBe("Imported");
    expect(ben.rejected).toEqual(["NOT_FOUND"]);
    expect(anna.shared.undo()).toBe(true);
    net.agree();
    expect(title(net.dashboard, "a")).toBe("a");
  });

  it("validates, dry-runs and checks revisions as any dashboard does", () => {
    const net = new Net();
    const { shared, up } = net.join();
    up.length = 0;
    const before = shared.document;
    expect(shared.execute(rename("nope", "x")).ok).toBe(false);
    expect(shared.execute(rename("a", "x"), { dryRun: true }).ok).toBe(true);
    const old = shared.execute(rename("a", "x"), { expectedRevision: shared.revision + 1 });
    expect(old).toMatchObject({ ok: false, errors: [{ code: "REVISION_CONFLICT" }] });
    expect(shared.document).toBe(before);
    expect(shared.canUndo).toBe(false);
    expect(up).toEqual([]);
  });

  it("tells listeners what changed it: the others' changes come as a replace", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    const origins: string[] = [];
    const unsubscribe = anna.shared.subscribe((event) => {
      expect(event.document).toBe(anna.shared.document);
      expect(event.revision).toBe(anna.shared.revision);
      origins.push(event.origin);
    });
    anna.shared.execute(rename("a", "1"));
    anna.shared.undo();
    anna.shared.redo();
    net.settle();
    expect(origins).toEqual(["execute", "undo", "redo"]); // its own coming back is no change
    ben.shared.execute(rename("b", "2"));
    net.settle();
    expect(origins.at(-1)).toBe("replace");
    unsubscribe();
    anna.shared.execute(rename("a", "3"));
    expect(origins).toHaveLength(4);
  });
});

describe("undo", () => {
  it("takes back only this person's changes", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    anna.shared.execute(rename("a", "Anna's"));
    net.settle();
    ben.shared.execute(rename("b", "Ben's"));
    net.settle();
    expect(anna.shared.undo()).toBe(true);
    net.agree();
    expect(title(net.dashboard, "a")).toBe("a");
    expect(title(net.dashboard, "b")).toBe("Ben's");
    expect(anna.shared.redo()).toBe(true);
    net.agree();
    expect(title(net.dashboard, "a")).toBe("Anna's");
    expect(anna.shared.canRedo).toBe(false);
  });

  it("leaves alone what someone else changed since", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    anna.shared.execute(rename("b", "Before"));
    anna.shared.execute(rename("a", "Anna's"));
    net.settle();
    ben.shared.execute(rename("a", "Ben's"));
    net.settle();
    // The last step shows nowhere any more: the one before it is undone.
    expect(anna.shared.undo()).toBe(true);
    net.agree();
    expect(title(net.dashboard, "a")).toBe("Ben's");
    expect(title(net.dashboard, "b")).toBe("b");
    expect(anna.shared.undo()).toBe(false);
  });

  it("leaves alone what someone else changed while the undo was on its way", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    anna.shared.execute(rename("a", "Anna's"));
    net.settle();
    ben.shared.execute(rename("a", "Ben's"));
    ben.connection.receive(ben.up.shift() as string);
    expect(anna.shared.undo()).toBe(true);
    net.agree();
    expect(title(net.dashboard, "a")).toBe("Ben's");
  });

  it("brings a removed widget back, moving down what was put in its place", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    anna.shared.execute({ type: "widget.remove", payload: { id: "a" } });
    net.settle();
    ben.shared.execute({ type: "layout.move", payload: { widgetId: "b", x: 0, y: 0 } });
    net.settle();
    expect(anna.shared.undo()).toBe(true);
    net.agree();
    expect(title(net.dashboard, "a")).toBe("a");
    expect(place(net.dashboard, "a")).toEqual([0, 0]);
    expect(place(net.dashboard, "b")).toEqual([0, 2]);
  });

  it("does not take away a page someone has put a widget on", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    anna.shared.execute({ type: "page.add", payload: { id: "one", title: "One" } });
    anna.shared.execute({ type: "page.add", payload: { id: "two", title: "Two" } });
    net.settle();
    ben.shared.execute({
      type: "layout.move",
      payload: { widgetId: "a", x: 0, y: 0, page: "two" },
    });
    net.settle();
    expect(anna.shared.undo()).toBe(false);
    expect(anna.rejected).toHaveLength(1);
    net.agree();
    expect(net.dashboard.document.pages).toHaveLength(2);
  });

  it("keeps the order of pages, and nulls inside a query", () => {
    const net = new Net();
    const { shared } = net.join();
    for (const id of ["one", "two", "three"])
      shared.execute({ type: "page.add", payload: { id, title: id } });
    shared.transaction([
      { type: "source.add", payload: { id: "s", adapter: "memory", connectionRef: "m" } },
      { type: "dataset.add", payload: { id: "d", source: "s", query: { match: { x: null } } } },
    ]);
    const before = shared.document;
    shared.execute({ type: "page.remove", payload: { id: "two" } });
    shared.undo();
    shared.execute({ type: "dataset.remove", payload: { id: "d" } });
    shared.undo();
    expect(shared.document).toEqual(before);
    net.agree();
  });
});

describe("connections", () => {
  it("goes on after a drop: what was missed comes, what was not sent goes", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    net.settle();
    anna.shared.execute(rename("a", "Offline"));
    anna.up.length = 0; // lost
    ben.shared.execute(rename("b", "Meanwhile"));
    net.settle();
    net.connect(anna);
    net.agree();
    expect(title(net.dashboard, "a")).toBe("Offline");
    expect(title(anna.shared, "b")).toBe("Meanwhile");
  });

  it("asks for what it missed when a later change comes first", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    net.settle();
    for (const to of ["1", "2"]) {
      anna.shared.execute(rename("a", to));
      anna.connection.receive(anna.up.shift() as string);
      anna.shared.receive(anna.down.shift() as string);
    }
    const [one, two] = ben.down.splice(0);
    ben.shared.receive(two as string);
    expect(title(ben.shared, "a")).toBe("a");
    net.agree();
    ben.shared.receive(one as string); // late: already here
    net.agree();
    expect(title(ben.shared, "a")).toBe("2");
  });

  it("keeps a change that comes before the first message of a new connection", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    net.settle();
    net.connect(anna);
    const first = anna.down.shift() as string;
    anna.down.length = 0;
    ben.shared.execute(rename("b", "Early"));
    ben.connection.receive(ben.up.shift() as string);
    anna.shared.receive(anna.down.shift() as string);
    anna.shared.receive(first);
    net.agree();
    expect(title(anna.shared, "b")).toBe("Early");
  });

  it("does not make twice a change that arrived before the drop", () => {
    const net = new Net();
    const anna = net.join();
    net.settle();
    anna.shared.execute(text("new", 0, 4));
    anna.connection.receive(anna.up.shift() as string);
    net.connect(anna);
    net.agree();
    expect(anna.rejected).toEqual([]);
    expect(anna.shared.canUndo).toBe(true);
  });

  it("gets the document when it is too far behind, or the hub is a new one", () => {
    const net = new Net(sample(), { limits: { logSize: 200 } });
    const [anna, ben] = [net.join(), net.join()];
    net.settle();
    for (let i = 0; i < 10; i++) {
      ben.shared.execute(rename("b", `Title ${i}`));
      ben.connection.receive(ben.up.shift() as string);
      ben.shared.receive(ben.down.shift() as string);
    }
    anna.shared.execute(rename("a", "Mine"));
    net.connect(anna);
    net.agree();
    expect(title(net.dashboard, "a")).toBe("Mine");

    vi.useFakeTimers({ now: Date.now() + 1000, toFake: ["Date"] });
    const stored = openDashboard(net.dashboard.document);
    if (!stored.ok) throw new Error("stored");
    const later = new Net(stored.value);
    vi.useRealTimers();
    anna.shared.execute(rename("c", "Unsent"));
    later.people.push(anna);
    later.connect(anna);
    later.agree();
    expect(title(later.dashboard, "c")).toBe("Unsent");
  });

  it("leaves: nothing more is sent or received", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    net.settle();
    anna.shared.leave();
    ben.shared.execute(rename("a", "Ben's"));
    net.settle();
    expect(anna.shared.execute(rename("b", "Mine")).ok).toBe(true);
    anna.shared.select("b");
    expect(anna.up).toEqual([]);
    expect(title(anna.shared, "a")).toBe("a");
  });

  it("does not start without the document, or with one it cannot read", () => {
    const options = { send: () => {}, name: "x", color: "#123" };
    for (const first of [
      "{",
      '{"type":"left","clientID":1}',
      '{"type":"snapshot","clientID":1,"version":1,"document":{"schemaVersion":999}}',
    ])
      expect(joinDashboard(first, options).ok).toBe(false);
    const sent: string[] = [];
    createHub(sample()).join((message) => sent.push(message));
    expect(joinDashboard(sent[0] as string, options).ok).toBe(true);
    expect(joinDashboard(sent[0] as string, { ...options, color: "red" })).toMatchObject({
      errors: [{ path: "/color" }],
    });
  });

  it("stops when it cannot make a change the hub made", () => {
    const net = new Net();
    const { shared, stopped, up, connection } = net.join();
    connection.receive(
      JSON.stringify({ type: "change", version: 0, change: { commands: [rename("a", "x")] } }),
    );
    const { version } = JSON.parse(net.people[0]?.down[0] as string);
    // The server knows a command this client does not have.
    const changes = [{ commands: [{ type: "custom.command" }] }];
    shared.receive(JSON.stringify({ type: "changes", version, changes }));
    up.length = 0;
    shared.execute(rename("a", "Here only"));
    expect(up).toEqual([]);
    expect(stopped).toEqual(["UNKNOWN_COMMAND"]);
  });
});

describe("the hub", () => {
  it("asks the app who may change what", () => {
    const net = new Net();
    const reader = net.join({ authorize: () => false });
    const writer = net.join({
      authorize: (change) =>
        "commands" in change && change.commands.every((c) => c.type.startsWith("widget.")),
    });
    reader.shared.execute(rename("a", "No"));
    expect(title(reader.shared, "a")).toBe("No");
    writer.shared.execute({ type: "theme.update", payload: { mode: "dark" } });
    writer.shared.execute(rename("b", "Yes"));
    net.agree();
    expect(title(net.dashboard, "a")).toBe("a");
    expect(title(net.dashboard, "b")).toBe("Yes");
    expect(net.dashboard.document.theme).toBeUndefined();
    expect(reader.rejected).toEqual(["FORBIDDEN"]);
    expect(writer.rejected).toEqual(["FORBIDDEN"]);
    expect(reader.shared.canUndo).toBe(false);
  });

  it("refuses what is not a change to this document, changing nothing", () => {
    const dashboard = sample();
    const before = dashboard.document;
    const sent: HubMessage[] = [];
    const client = createHub(dashboard, { limits: { messageSize: 100_000 } }).join((m) =>
      sent.push(JSON.parse(m)),
    );
    const { version } = sent[0] as Extract<HubMessage, { type: "snapshot" }>;
    const edit = (path: string[], value?: unknown, was?: unknown) => ({
      type: "change",
      version,
      change: { edits: [{ path, value, was }] },
    });
    const bad: unknown[] = [
      "{",
      null,
      [],
      { type: "nope" },
      { type: "change", version },
      { type: "change", version, change: { commands: [] } },
      { type: "change", version, change: { commands: [{ type: "nope" }] } },
      { type: "change", version, change: { document: { title: "no" } } },
      `{"type":"change","version":${version},"change":{"commands":[{"type":"widget.update","payload":{"id":"a","changes":{"options":${"[".repeat(40_000)}${"]".repeat(40_000)}}}}]}}`,
      { type: "change", version: version - 1, change: { commands: [rename("a", "x")] } },
      { type: "change", version, change: { commands: [rename("a", "x".repeat(100_000))] } },
      edit(["__proto__", "polluted"], true),
      edit(["widgets", "__proto__"], { polluted: true }),
      edit(["widgets", "a", "nope"], 1),
      edit(["places", "a", "h"], -5, 2),
      edit(["pageOrder"], "x", []),
      edit(["schemaVersion"], 2, 1),
    ];
    for (const message of bad) {
      sent.length = 0;
      client.receive(typeof message === "string" ? message : JSON.stringify(message));
      expect(
        sent.map((m) => m.type),
        JSON.stringify(message)?.slice(0, 200),
      ).toEqual(["refused"]);
    }
    expect(dashboard.document).toBe(before);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it("sends what the server does to the dashboard, an agent's changes and undo included", async () => {
    const net = new Net();
    const anna = net.join();
    const session = openAgentSession(net.dashboard);
    const call = (name: string, args: unknown) =>
      session.tools.find((t) => t.name === name)?.call(args);
    const add = { type: "widget.add", payload: { type: "text", options: { content: "Agent" } } };
    expect(await call("execute", { commands: [add] })).toMatchObject({ ok: true });
    anna.shared.execute(rename("a", "Anna's"));
    net.agree();
    expect(Object.keys(anna.shared.document.widgets)).toHaveLength(4);
    net.dashboard.undo();
    net.agree();
  });

  it("stays exact when the app changes the dashboard while being told of a change", () => {
    const dashboard = sample();
    // Before the hub listens, so the hub hears of the second change first.
    dashboard.subscribe((event) => {
      const { a, b } = event.document.widgets;
      if (a?.title === "x" && b?.title === "b") dashboard.execute(rename("b", "after x"));
    });
    const net = new Net(dashboard);
    const [anna] = [net.join(), net.join()];
    anna?.shared.execute(rename("a", "x"));
    net.agree();
    expect(title(net.dashboard, "b")).toBe("after x");
    // Its own change was answered: the next one goes out too.
    anna?.shared.execute(rename("c", "next"));
    net.agree();
    expect(title(net.dashboard, "c")).toBe("next");
    expect(anna?.rejected).toEqual([]);
  });

  it("sends the server's own changes whatever their size, extra fields or ids", () => {
    const dashboard = createDashboard(
      {},
      { newId: (base, taken) => `${base}-x${[...taken].length}` },
    );
    const net = new Net(dashboard);
    net.join();
    const add = { type: "page.add", payload: { title: "Page" }, note: "from a script" };
    expect(dashboard.execute(add).ok).toBe(true);
    net.agree();

    const plain = new Net();
    const { shared } = plain.join();
    const many = Array.from({ length: 1001 }, (_, i) => rename("a", `${i}`));
    expect(plain.dashboard.transaction(many).ok).toBe(true);
    expect(plain.dashboard.execute({ ...rename("b", "x"), note: "y" } as Command).ok).toBe(true);
    plain.agree();
    // The limit is for clients.
    expect(shared.transaction(many).ok).toBe(true);
    plain.agree();
    expect(plain.people[0]?.rejected).toEqual(["INVALID_MESSAGE"]);
  });

  it("shows the id the hub gave to what an extension command added", () => {
    const note: CommandDefinition = {
      type: "note.add",
      description: "Add a page for notes.",
      payload: z.object({}),
      apply(draft, _payload, ctx) {
        const pages = draft.pages ?? [];
        const id = ctx.newId(
          "note",
          pages.map((page) => page.id),
        );
        draft.pages = [...pages, { id, title: "Notes" }];
      },
    };
    const net = new Net(createDashboard({}, { commands: [note] }));
    const anna = net.join(undefined, [note]);
    expect(anna.shared.execute({ type: "note.add" }).ok).toBe(true);
    net.agree();
  });

  it("tells everyone of a change even when the app fails to store it", () => {
    const dashboard = sample();
    dashboard.subscribe(() => {
      throw new Error("disk full");
    });
    const net = new Net(dashboard);
    const [anna, ben] = [net.join(), net.join()];
    net.settle();
    anna.shared.execute(rename("a", "x"));
    expect(() => net.settle()).toThrow("disk full");
    net.agree();
    expect(title(ben.shared, "a")).toBe("x");
  });

  it("goes on when one connection is broken", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    let broken = false;
    net.hub.join(() => {
      if (broken) throw new Error("closed");
    });
    broken = true;
    anna.shared.execute(rename("a", "x"));
    net.agree();
    expect(title(ben.shared, "a")).toBe("x");
  });
});

describe("people", () => {
  it("shows who is here and what they have selected", () => {
    const net = new Net();
    const anna = net.join();
    const told = vi.fn();
    anna.shared.subscribePeers(told);
    anna.shared.select("a");
    net.settle();
    const ben = net.join();
    net.settle();
    expect(ben.shared.peers).toMatchObject([{ name: "Person 1", color: "#1d4ed8", selected: "a" }]);
    expect(anna.shared.peers).toMatchObject([{ name: "Person 2", selected: null }]);
    ben.shared.select("b");
    net.settle();
    expect(anna.shared.peers).toMatchObject([{ selected: "b" }]);

    net.connect(anna); // back with another id, once
    net.settle();
    expect(ben.shared.peers).toHaveLength(1);
    expect(ben.shared.peers).toMatchObject([{ name: "Person 1", selected: "a" }]);
    expect(anna.shared.peers).toHaveLength(1);

    ben.connection.leave();
    net.settle();
    expect(anna.shared.peers).toEqual([]);
    expect(told).toHaveBeenCalled();
  });

  it("does not let a client speak for another", () => {
    const net = new Net();
    const [anna, ben] = [net.join(), net.join()];
    net.settle();
    const presence = { type: "presence", name: "B", color: "#000", selected: null };
    anna.connection.receive(JSON.stringify({ ...presence, clientID: ben.connection.clientID }));
    net.settle();
    expect(ben.shared.peers).toMatchObject([{ name: "Person 1" }]);
  });
});

describe("invariants (property-based)", () => {
  const id = fc.constantFrom("a", "b", "c", "d");
  const page = fc.constantFrom("p", "q");
  const command: fc.Arbitrary<Command> = fc.oneof(
    id.map((w) => text(w, 0, 20)),
    id.map((w) => ({ type: "widget.remove", payload: { id: w } })),
    id.map((w) => ({ type: "widget.duplicate", payload: { id: w } })),
    fc.tuple(id, fc.string({ minLength: 1, maxLength: 3 })).map(([w, t]) => rename(w, t)),
    fc.record({
      type: fc.constant("layout.move"),
      payload: fc.record({
        widgetId: id,
        x: fc.nat(8),
        y: fc.nat(6),
        collision: fc.constant("push"),
      }),
    }),
    page.map((p) => ({ type: "page.add", payload: { id: p, title: p, position: 0 } })),
    page.map((p) => ({ type: "page.remove", payload: { id: p } })),
    fc.tuple(id, page).map(([widgetId, p]) => ({
      type: "layout.move",
      payload: { widgetId, x: 0, y: 0, page: p, collision: "push" },
    })),
  );
  const who = fc.nat(2);
  // The third only watches: no change of its own, refused, tells it that it is behind.
  const editor = fc.nat(1);
  const event = fc.oneof(
    { weight: 12, arbitrary: fc.record({ who: editor, command }) },
    { weight: 3, arbitrary: fc.record({ who: editor, travel: fc.constantFrom("undo", "redo") }) },
    // Deliver any message on its way, not only the next; `twice` leaves it there as well.
    {
      weight: 60,
      arbitrary: fc.record({
        who,
        way: fc.constantFrom("up", "down"),
        at: fc.nat(),
        twice: fc.constantFrom(false, false, false, true),
      }),
    },
    { weight: 1, arbitrary: fc.record({ who, drop: fc.constant(true) }) },
  );

  it("everyone ends with the hub's document, whatever is reordered, repeated or lost in a drop", async () => {
    await fc.assert(
      fc.property(
        fc.array(event, { maxLength: 80, size: "max" }),
        fc.constantFrom(150, 5_000_000),
        (events, logSize) => {
          const net = new Net(sample(), { limits: { logSize } });
          for (let i = 0; i < 3; i++) net.join();
          net.settle();
          for (const e of events) {
            const person = net.people[e.who] as Person;
            if ("command" in e) person.shared.execute(e.command);
            else if ("travel" in e) person.shared[e.travel as "undo" | "redo"]();
            else if ("drop" in e) net.connect(person);
            else {
              const queue = person[e.way as "up" | "down"];
              if (queue.length === 0) continue;
              const at = e.at % queue.length;
              const message = queue[at] as string;
              if (!e.twice) queue.splice(at, 1);
              if (e.way === "up") person.connection.receive(message);
              else person.shared.receive(message);
            }
            expect(parseDashboard(person.shared.document).ok).toBe(true);
          }
          net.agree();
          for (const person of net.people) {
            expect(person.stopped).toEqual([]);
            // Nothing is stuck: one more change still reaches everyone.
            expect(
              person.shared.execute({
                type: "dashboard.updateMetadata",
                payload: { title: `By ${person.connection.clientID}` },
              }).ok,
            ).toBe(true);
            net.agree();
            expect(net.dashboard.document.metadata.title).toBe(`By ${person.connection.clientID}`);
          }
        },
      ),
      { numRuns: 100 },
    );
  }, 60_000);

  it("alone, undoing everything gives back the start, and redoing everything the end", async () => {
    await fc.assert(
      fc.property(fc.array(command, { maxLength: 20 }), (commands) => {
        const net = new Net();
        const { shared } = net.join();
        const start = shared.document;
        for (const c of commands) shared.execute(c);
        const end = shared.document;
        while (shared.canUndo) shared.undo();
        // A widget put back is the last of the list, which only says the order they were added in.
        const sorted = (d: typeof start) => ({
          ...d,
          layout: {
            ...d.layout,
            items: [...d.layout.items].sort((a, b) => (a.widgetId < b.widgetId ? -1 : 1)),
          },
        });
        expect(sorted(shared.document)).toEqual(sorted(start));
        while (shared.canRedo) shared.redo();
        expect(sorted(shared.document)).toEqual(sorted(end));
        net.agree();
      }),
    );
  });
});
