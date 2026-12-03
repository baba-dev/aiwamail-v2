import { connect } from "cloudflare:sockets";
import PostalMime from "postal-mime";
import { makeHandler } from "./http.mjs";
import { workspaceRouter } from "./workspace-router.mjs";
export default {fetch:workspaceRouter(makeHandler(connect,(bytes,options)=>PostalMime.parse(bytes,options)))};
