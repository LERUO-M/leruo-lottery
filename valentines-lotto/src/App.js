import React, { useState, useEffect, useCallback } from 'react';
import { ethers } from 'ethers';
import './App.css';

// Contract Address
const CONTRACT_ADDRESS = "0xd5942ada53b490b868d93348F67d02E56c304818";
const SEPOLIA_CHAIN_ID = "0xaa36a7";

// Simplified ABI based on Valottery.sol
const CONTRACT_ABI = [
  "function enter(uint256[] calldata numbers) external payable",
  "function pickWinner() external returns (uint256 requestId)",
  "function TICKET_PRICE() view returns (uint256)",
  "function prizePool() view returns (uint256)",
  "function roundEndTime() view returns (uint256)",
  "function lastRequestId() view returns (uint256)",
  "function currentRoundId() view returns (uint256)",
  "function getRequestStatus(uint256 _requestId) external view returns (bool fulfilled, uint256[] memory randomWords)",
  "event RequestFulfilled(uint256 requestId, uint256[] randomWords)",
  "event RoundEnded(uint256 roundId, uint256 rolledOverPot)"
];

function App() {
  const [provider, setProvider] = useState(null);
  const [contract, setContract] = useState(null);
  const [account, setAccount] = useState(null);
  
  // Game State
  const [ticketPrice, setTicketPrice] = useState("0");
  const [currentRound, setCurrentRound] = useState("0");
  const [prizePool, setPrizePool] = useState("0");
  const [roundEndTime, setRoundEndTime] = useState(0);
  const [winningNumbers, setWinningNumbers] = useState([]);
  const [userNumbers, setUserNumbers] = useState(Array(7).fill(""));
  const [status, setStatus] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // Helper to load game data
  const loadGameData = async (signer) => {
    try {
      const network = await signer.provider.getNetwork();
      if (network.chainId !== 11155111n) {
        setStatus("Wrong Network. Please switch to Sepolia.");
        return;
      }

      const _contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      setContract(_contract);
      setAccount(await signer.getAddress());
      
      // Load initial data
      const price = await _contract.TICKET_PRICE();
      setTicketPrice(ethers.formatEther(price));
      
      const pool = await _contract.prizePool();
      setPrizePool(ethers.formatEther(pool));

      const endTime = await _contract.roundEndTime();
      setRoundEndTime(Number(endTime));

      const roundId = await _contract.currentRoundId();
      setCurrentRound(roundId.toString());

      // Fetch last winning numbers
      const lastReqId = await _contract.lastRequestId();
      if (lastReqId > 0) {
          const status = await _contract.getRequestStatus(lastReqId);
          if (status.fulfilled) {
              setWinningNumbers(status.randomWords.map(n => Number(n)));
          }
      }
    } catch (error) {
      console.error("Data load error:", error);
      setStatus("Error loading game data. Ensure you are on the correct network.");
    }
  };

  // Initialize Ethers (Connect Wallet)
  const init = useCallback(async () => {
    if (window.ethereum) {
      try {
        await window.ethereum.request({ method: 'eth_requestAccounts' });
        
        const chainId = await window.ethereum.request({ method: 'eth_chainId' });
        if (chainId !== SEPOLIA_CHAIN_ID) {
          await window.ethereum.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: SEPOLIA_CHAIN_ID }],
          });
        }

        const _provider = new ethers.BrowserProvider(window.ethereum);
        setProvider(_provider);
        const _signer = await _provider.getSigner();
        await loadGameData(_signer);
      } catch (error) {
        console.error("Initialization error:", error);
        setStatus("Connection Error: " + (error.message || "Wallet not detected."));
      }
    } else {
      setStatus("Please install MetaMask!");
    }
  }, []);

  // Check connection on mount
  useEffect(() => {
    const checkConnection = async () => {
      if (window.ethereum) {
        try {
          const accounts = await window.ethereum.request({ method: 'eth_accounts' });
          if (accounts.length > 0) {
            const _provider = new ethers.BrowserProvider(window.ethereum);
            setProvider(_provider);
            const _signer = await _provider.getSigner();
            await loadGameData(_signer);
          }
          
          // Listeners
          window.ethereum.on('accountsChanged', (accs) => {
             if (accs.length > 0) window.location.reload();
             else { setAccount(null); setContract(null); }
          });
          window.ethereum.on('chainChanged', () => window.location.reload());

        } catch (err) {
          console.error("Check connection failed", err);
        }
      }
    };
    
    checkConnection();
    
    return () => {
      if (window.ethereum && window.ethereum.removeListener) {
         window.ethereum.removeAllListeners('accountsChanged');
         window.ethereum.removeAllListeners('chainChanged');
      }
    };
  }, []);

  // Handle Number Input
  const handleNumberChange = (index, value) => {
    const newNumbers = [...userNumbers];
    // Only allow numbers 1-49
    if (value === "" || (Number(value) >= 1 && Number(value) <= 49)) {
        newNumbers[index] = value;
        setUserNumbers(newNumbers);
    }
  };

  // Buy Ticket
  const buyTicket = async () => {
    if (!contract) return;
    setIsLoading(true);
    setStatus("Initiating transaction protocol...");

    try {
      // Convert inputs to integers for the contract
      const formattedNumbers = userNumbers.map(n => Number(n));
      
      // Validate
      if (formattedNumbers.includes(0) || formattedNumbers.includes(NaN)) {
          throw new Error("Please fill all 7 numbers (1-49).");
      }

      const tx = await contract.enter(formattedNumbers, {
        value: ethers.parseEther(ticketPrice)
      });
      
      setStatus("Broadcasting to network... Awaiting block confirmation.");
      await tx.wait();
      setStatus("Access Granted. Ticket secured on-chain.");
      
      // Refresh pool
      const pool = await contract.prizePool();
      setPrizePool(ethers.formatEther(pool));
      
      // Save played numbers to local storage for user reference
      localStorage.setItem('lastPlayedNumbers', JSON.stringify(formattedNumbers));

    } catch (error) {
      console.error(error);
      setStatus("Transaction failed: " + (error.reason || error.message));
    } finally {
      setIsLoading(false);
    }
  };

  // Draw Winner (Anyone can call if time is up)
  const drawWinner = async () => {
      if (!contract) return;
      setIsLoading(true);
      setStatus("Requesting Entropy from the Void...");
      try {
          const tx = await contract.pickWinner();
          await tx.wait();
          setStatus("Oracle Sync Initiated. Awaiting Quantum Randomness...");
      } catch (error) {
          console.error(error);
          setStatus("Draw failed: " + (error.reason || error.message));
      } finally {
          setIsLoading(false);
      }
  };

  // Helper to check if round is over
  const isRoundOver = Date.now() / 1000 > roundEndTime && roundEndTime !== 0;
  const myLastNumbers = JSON.parse(localStorage.getItem('lastPlayedNumbers') || "[]");

  return (
    <div className="App">
      <header className="App-header">
        <h1>🔮 CYBER LOTTO 2077 🔮</h1>
        {!account ? (
            <button className="connect-btn" onClick={init}>Connect Wallet</button>
        ) : (
            <p className="account">Connected: {account.slice(0,6)}...{account.slice(-4)}</p>
        )}
      </header>

      <main>
        <div className="stats-container">
            <div className="stat-card">
                <h3>Round</h3>
                <p className="stat-value">#{currentRound}</p>
            </div>
            <div className="stat-card">
                <h3>Prize Pool</h3>
                <p className="stat-value">{prizePool} ETH</p>
            </div>
            <div className="stat-card">
                <h3>Ticket Price</h3>
                <p className="stat-value">{ticketPrice} ETH</p>
            </div>
            <div className="stat-card">
                <h3>Status</h3>
                <p className="stat-value">
                    {roundEndTime === 0 ? "Idle" : 
                     isRoundOver ? "Round Closed" : "Live"}
                </p>
            </div>
        </div>

        <div className="game-section">
            <h2>Select Sequence</h2>
            <p className="subtitle">Choose numbers between 1 and 49</p>
            
            <div className="number-inputs">
                {userNumbers.map((num, idx) => (
                    <input
                        key={idx}
                        type="number"
                        min="1"
                        max="49"
                        value={num}
                        onChange={(e) => handleNumberChange(idx, e.target.value)}
                        placeholder={idx + 1}
                        disabled={isLoading || isRoundOver}
                    />
                ))}
            </div>

            <button 
                className="action-btn" 
                onClick={buyTicket} 
                disabled={isLoading || isRoundOver || !account}
            >
                {isLoading ? "Processing..." : `Mint Ticket (${ticketPrice} ETH)`}
            </button>

            {status && <p className="status-message">{status}</p>}
        </div>

        <div className="admin-section">
            {isRoundOver && <p>Round cycle complete.</p>}
            <button className="draw-btn" onClick={drawWinner} disabled={isLoading}>
                Initialize Draw Sequence
            </button>
        </div>

        {winningNumbers.length > 0 && (
            <div className="results-section">
                <h2>Previous Cycle Results</h2>
                <div className="winning-numbers">
                    {winningNumbers.map((num, idx) => (
                        <span key={idx} className="ball winning">{num}</span>
                    ))}
                </div>
                
                {myLastNumbers.length > 0 && (
                    <div className="comparison">
                        <h3>Your Sequence:</h3>
                        <div className="winning-numbers">
                            {myLastNumbers.map((num, idx) => (
                                <span 
                                    key={idx} 
                                    className={`ball ${winningNumbers.includes(num) ? "match" : "miss"}`}
                                >
                                    {num}
                                </span>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        )}
      </main>
    </div>
  );
}

export default App;
