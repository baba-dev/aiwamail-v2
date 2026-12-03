import { connect } from "cloudflare:sockets";
import { makeHandler } from "./http.mjs";
export default {fetch:makeHandler(connect)};
