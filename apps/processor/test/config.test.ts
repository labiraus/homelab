import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "pg";
import { postgresConfig } from "../src/config.js";

test("the driver recovers raw PostgreSQL credentials and explicit DSNs take precedence", () => {
	const original = process.env;
	try {
		process.env = {
			POSTGRES_USER: "user@team", POSTGRES_PASSWORD: "synthetic/#%?@:",
			POSTGRES_DATABASE: "sample #db", POSTGRES_HOST: "::1",
		};
		const client = new Client(postgresConfig());
		assert.equal(client.user, process.env.POSTGRES_USER);
		assert.equal(client.password, process.env.POSTGRES_PASSWORD);
		assert.equal(client.database, process.env.POSTGRES_DATABASE);
		assert.equal(client.host, "::1");
		process.env.POSTGRES_CONNECTION_STRING = "postgres://localhost/explicit";
		assert.equal(postgresConfig().connectionString, process.env.POSTGRES_CONNECTION_STRING);
	} finally {
		process.env = original;
	}
});
