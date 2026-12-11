import bcrypt from "bcrypt"
import User from "../models/User.js"

export const registerUser = async (req, res) => 
{
    try{
    const {username, email, password } = req.body;

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
        username,
        email,
        password: hashedPassword

    });

   res.status(201).json({
    message: "User registered succesfully!"
   });
}
   catch(error)
   {
    if(error.code == 11000)
    {
        return res.status(409).json({message: "That email is already registered!"});
    }
    res.status(500).json({message: `Something went wrong when trying to register the user!: ${error.message}`});
   }

};