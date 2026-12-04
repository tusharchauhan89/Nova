import "./Register.css";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff, Disc3 } from "lucide-react";
import { register } from "../../services/auth";
import { redirectToSpotifyLogin } from "../../services/spotify";

// Put the Grove logo image in your assets folder and update the path
import groveLogo from "../../assets/image.png";

function Register() {
  const navigate = useNavigate();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      await register(email, password, fullName);
      navigate("/");
    } catch (err: any) {
      setError(err?.response?.data?.detail || "Registration failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="register-page">
      <div className="register-card">
        {/* LEFT SIDE */}
        <div className="register-left">
          <div className="left-header">
            <div className="logo-row">
              <span className="logo-icon">♪</span>
              <h1>Grove</h1>
            </div>
            <p className="tagline">
              Millions of songs.<br />
              Free on Grove.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="register-form">
            <div className="form-group">
              <label>Full Name</label>
              <input
                type="text"
                placeholder="John Doe"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label>Email</label>
              <input
                type="email"
                placeholder="example@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label>Password</label>
              <div className="password-wrapper">
                <input
                  type={showPassword ? "text" : "password"}
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="toggle-password"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {error && <p className="error-text">{error}</p>}

            <button type="submit" className="submit-btn" disabled={loading}>
              {loading ? "Creating Account..." : "Create Account"}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setError("");
              redirectToSpotifyLogin().catch((err: unknown) => {
                setError(
                  err instanceof Error
                    ? err.message
                    : "Could not start Spotify login."
                );
              });
            }}
            style={{
              marginTop: 12,
              width: "100%",
              padding: "12px 14px",
              borderRadius: 500,
              border: "1px solid rgba(29, 185, 84, 0.45)",
              background: "rgba(29, 185, 84, 0.12)",
              color: "#1ed760",
              fontSize: 14,
              fontWeight: 700,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            <Disc3 size={17} />
            Continue with Spotify
          </button>

          <p className="footer-text">
            Already have an account?{" "}
            <Link to="/login">Log In</Link>
          </p>
        </div>

        {/* RIGHT SIDE - Grove Logo */}
        <div className="register-right">
          <img
            src={groveLogo}
            alt="Grove"
            className="grove-img"
          />
          <h3>Join the groove</h3>
          <p>Create your free account and start streaming.</p>
        </div>
      </div>
    </div>
  );
}

export default Register;