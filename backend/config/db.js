import mongoose from "mongoose"
import dotenv from "dotenv"

export const connectDB = async() =>
{
    try{
        await mongoose.connect(process.env.MONGO_URI)
        console.log("MongoDB connected!");
    }
    catch(error)
    {
        console.error("Something went wrong when trying to establish connection to the MongoDB servers!", error.message);
        process.exit(1);

    }
}
