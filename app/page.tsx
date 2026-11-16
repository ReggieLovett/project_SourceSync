import Dashboard from "./components/Dashboard";
import { historyPerVisitor, isHosted } from "../lib/config";

/**
 * Server entry: tells the dashboard which vector database the server uses and where
 * History is kept, so its labels match. Those settings are server-only environment
 * variables the client can't read. The page is prerendered, so it follows the
 * environment at build time; on Vercel, changing a variable needs a redeploy, which rebuilds.
 */
export default function Page() {
  const historyNote = !isHosted()
    ? "Every chat and every check is saved automatically on this computer."
    : historyPerVisitor()
      ? "Every chat and every check is saved automatically, and only this browser can see them."
      : "Every chat and every check is saved automatically to this site, for everyone with the password.";
  return (
    <Dashboard
      vectorDb={process.env.PINECONE_API_KEY?.trim() ? "Pinecone" : "ChromaDB"}
      historyNote={historyNote}
    />
  );
}
