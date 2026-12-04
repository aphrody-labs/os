export * from "./custom.js";

export default {
  async fetch(): Promise<Response> {
    return new Response("Deployment Information worker is running.", {
      headers: { "content-type": "text/plain" },
    });
  },
};
