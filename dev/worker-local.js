// Entry point for `npm run dev` only. Production uses src/worker.js, which never
// imports the stand-in. With a TYPESAFE_API_KEY in .dev.vars, Jev is used here.
import { createApp } from "../src/app.js";
import { chooseDecider } from "../src/decide.js";
import { stubDecider } from "./stub-decider.js";

export { Ledger } from "../src/ledger.js";
export default createApp({ makeDecider: (env) => chooseDecider(env) ?? stubDecider });
