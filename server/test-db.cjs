
require("dotenv").config();

const mongoose = require("mongoose");
const dns = require("node:dns");

async function testConnection() {
    try {
        const uri = process.env.MONGO_URI;

        if (!uri) {
            throw new Error("MONGO_URI is missing");
        }

        if (process.env.MONGO_DNS_SERVERS) {
            dns.setServers(
                process.env.MONGO_DNS_SERVERS
                    .split(",")
                    .map(server => server.trim())
            );
        }

        console.log("Connecting to MongoDB Atlas...");

        await mongoose.connect(uri, {
            serverSelectionTimeoutMS: 10000
        });

        console.log("MongoDB Connected Successfully!");
        console.log("Database:", mongoose.connection.name);

    } catch (error) {
        console.error("Connection Failed!");
        console.error("Error Name:", error.name);
        console.error("Error Code:", error.code);
        console.error("Error Message:", error.message);
        process.exitCode = 1;
    } finally {
        await mongoose.disconnect();
    }
}

testConnection();
