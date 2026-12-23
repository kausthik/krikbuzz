import express from "express";

const app = express();
app.use(express.json());

app.get("/api/health", (req, res)=>{
    res.json({
        status: "ok"
    })
})

const port = Number(process.env.PORT) || 3020;
app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
